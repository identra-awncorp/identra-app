import type { ActivityLog, AppSettings, Credential, PersonalInfo, ShareLock } from '../../types';
import { normalizeAppSettings } from './appSettingsDefaults';

export interface PersistedAppState {
  credentials: Credential[];
  logs: ActivityLog[];
  profile: PersonalInfo;
  settings: AppSettings;
  /** Delivered shares' locks kept while the sharing history is off (none in older stored data). */
  shareLocks?: ShareLock[];
}

export interface CreateActivityLogInput {
  title: string;
  description: string;
  partner: string;
  type?: ActivityLog['type'];
}

const FULL_NAME_ATTRIBUTE_KEY = 'subject.fullName';

function createActivityLogId(createdAt: Date): string {
  const uuid = globalThis.crypto?.randomUUID?.();
  if (uuid) return `activity-${uuid}`;

  return `activity-${createdAt.getTime()}-${Math.random().toString(36).slice(2, 10)}`;
}

export function upsertCredentialInAppState(
  state: PersistedAppState,
  credential: Credential,
): PersistedAppState {
  return {
    ...state,
    credentials: [credential, ...state.credentials.filter((item) => item.id !== credential.id)],
  };
}

export function createActivityLog(
  input: CreateActivityLogInput,
  createdAt: Date = new Date(),
): ActivityLog {
  return {
    id: createActivityLogId(createdAt),
    timestamp: createdAt.toISOString(),
    title: input.title,
    description: input.description,
    partner: input.partner,
    type: input.type ?? 'add',
    unread: true,
    isNew: true,
  };
}

/** The lock part of a share's entry that left the phone without a success ("sent, no result" or "may have been sent", with its deadline); null for anything else. */
function shareLockOf(log: ActivityLog): ShareLock | null {
  const { id, requestRef, credentialId, sharedClaims, sends, lockedUntil } = log;
  const unanswered = log.status === 'pending' || log.status === 'uncertain' || log.status === 'failed';
  return log.type === 'share' && unanswered && requestRef && credentialId && sharedClaims && sends && lockedUntil
    ? { id, requestRef, credentialId, sharedClaims, sends, lockedUntil, ...(log.status !== 'pending' ? { maybeSent: true as const } : {}) }
    : null;
}

/** The SDK pin's life (presentation.ts PIN_MS): a "sent, no result" entry written without a deadline locks that long from its time. */
const SHARE_LOCK_MS = 600_000;

/** The lock an entry of the history holds for its request (what sentShareOf reads), as a stored lock; null when it holds none. */
function entryLockOf(log: ActivityLog): ShareLock | null {
  if (log.type === 'share' && log.status === 'pending' && !log.lockedUntil && Number.isFinite(Date.parse(log.timestamp))) {
    return shareLockOf({ ...log, lockedUntil: new Date(Date.parse(log.timestamp) + SHARE_LOCK_MS).toISOString() });
  }
  return shareLockOf(log);
}

/**
 * `after` (a reset, or history entries removed), still holding every live "may have been sent" lock
 * that `before` held (M1, UX-003-b): its stored locks, and the lock of each history entry that
 * `after` no longer has, moved into `shareLocks`. A lock ends only by its own deadline
 * (dropExpiredShareLocksInAppState) or by a newer write for its request, never by tidying the data.
 */
export function keepingShareLocks(before: PersistedAppState, after: PersistedAppState, nowMs: number = Date.now()): PersistedAppState {
  const stored = after.shareLocks ?? before.shareLocks ?? [];
  const still = new Set(after.logs.map((log) => log.id));
  // A request still locked by an entry or a stored lock keeps that one (the newer); only the lost ones move.
  const held = new Set([...stored.map((l) => l.requestRef), ...after.logs.map(entryLockOf).flatMap((l) => (l ? [l.requestRef] : []))]);
  const moved = before.logs
    .filter((log) => !still.has(log.id))
    .map(entryLockOf)
    // A lock the stored state would refuse to load (no claims) is not written (security re-review G3).
    .filter((lock): lock is ShareLock => lock !== null && lock.sharedClaims.length > 0 && Date.parse(lock.lockedUntil) > nowMs && !held.has(lock.requestRef));
  if (moved.length === 0) return after.shareLocks !== undefined || before.shareLocks === undefined ? after : { ...after, shareLocks: stored };
  return { ...after, shareLocks: [...stored, ...moved] };
}

export function addActivityLogToAppState(
  state: PersistedAppState,
  log: ActivityLog,
): PersistedAppState {
  // A newer write for the same request replaces its lock (history on: the entry carries it from now on).
  const locks = state.shareLocks ?? [];
  const others = locks.filter((l) => l.id !== log.id && (!log.requestRef || l.requestRef !== log.requestRef));

  if (!state.settings.flowSettings.identity.activityLogging) {
    // History off: nothing is recorded, except what keeps a delivered request locked until its deadline.
    const lock = shareLockOf(log);
    if (!lock && others.length === locks.length) return state;
    return { ...state, shareLocks: lock ? [lock, ...others] : others };
  }

  return {
    ...state,
    logs: [{ ...log, unread: true, isNew: true }, ...state.logs.filter((item) => item.id !== log.id)],
    shareLocks: others,
  };
}

/** A share lock is a 600 s lock, not a record: it goes once its deadline has passed. */
export function dropExpiredShareLocksInAppState(state: PersistedAppState, nowMs: number): PersistedAppState {
  const locks = state.shareLocks ?? [];
  const kept = locks.filter((l) => Date.parse(l.lockedUntil) > nowMs);
  return kept.length === locks.length ? state : { ...state, shareLocks: kept };
}

export function updateActivityLogInAppState(
  state: PersistedAppState,
  id: string,
  updates: Partial<ActivityLog>,
): PersistedAppState {
  return {
    ...state,
    logs: state.logs.map((log) => (log.id === id ? { ...log, ...updates } : log)),
  };
}

/** A wallet document was removed: its sharing records (verifier and field names) go with it. */
export function removeCredentialActivityFromAppState(state: PersistedAppState, credentialId: string, nowMs?: number): PersistedAppState {
  return keepingShareLocks(state, { ...state, logs: state.logs.filter((log) => log.credentialId !== credentialId) }, nowMs);
}

export function removeActivityLogFromAppState(
  state: PersistedAppState,
  id: string,
  nowMs?: number,
): PersistedAppState {
  return keepingShareLocks(state, {
    ...state,
    logs: state.logs.filter((log) => log.id !== id),
  }, nowMs);
}

export function markAllActivityLogsReadInAppState(state: PersistedAppState): PersistedAppState {
  if (!state.logs.some((log) => log.unread)) return state;

  return {
    ...state,
    logs: state.logs.map((log) =>
      log.unread ? { ...log, unread: false, isNew: log.isNew === true } : log,
    ),
  };
}

export function clearNewActivityHighlightsInAppState(state: PersistedAppState): PersistedAppState {
  if (!state.logs.some((log) => log.isNew)) return state;

  return {
    ...state,
    logs: state.logs.map((log) => (log.isNew ? { ...log, isNew: false } : log)),
  };
}

export function expirePendingActivityLogsInAppState(
  state: PersistedAppState,
  nowMs: number,
  failedDescription: string,
): PersistedAppState {
  let changed = false;

  const logs = state.logs.map((log) => {
    const expiresAtMs = log.expiresAt ? new Date(log.expiresAt).getTime() : Number.NaN;

    if (log.status === 'pending' && Number.isFinite(expiresAtMs) && expiresAtMs <= nowMs) {
      changed = true;
      return {
        ...log,
        status: 'failed' as const,
        description: failedDescription,
        unread: true,
        isNew: true,
      };
    }

    return log;
  });

  return changed ? { ...state, logs } : state;
}

export function updateProfileInAppState(
  state: PersistedAppState,
  profile: PersonalInfo,
): PersistedAppState {
  return {
    ...state,
    profile,
    credentials: state.credentials.map((credential) => ({
      ...credential,
      attributes: credential.attributes.map((attribute) =>
        attribute.key === FULL_NAME_ATTRIBUTE_KEY
          ? { ...attribute, value: profile.fullName }
          : attribute,
      ),
    })),
  };
}

export function updateSettingsInAppState(
  state: PersistedAppState,
  settings: Partial<AppSettings>,
): PersistedAppState {
  const nextSettings = normalizeAppSettings({ ...state.settings, ...settings });

  if ('hideSensitiveData' in settings) {
    nextSettings.flowSettings.identity = {
      ...nextSettings.flowSettings.identity,
      hideSensitiveData: nextSettings.hideSensitiveData,
    };
  }

  return {
    ...state,
    settings: nextSettings,
  };
}

export function removeDemoDataFromAppState(state: PersistedAppState, nowMs?: number): PersistedAppState {
  return keepingShareLocks(state, {
    ...state,
    credentials: state.credentials.filter((credential) => !credential.isDemo),
    logs: state.logs.filter((log) => !log.isDemo),
  }, nowMs);
}

/**
 * A provisional "may have been sent" record (written before the send, security re-review G1) whose
 * send left nothing: its entry and its lock go. Only for that record id; never a tidying path.
 */
export function discardProvisionalShareInAppState(state: PersistedAppState, id: string): PersistedAppState {
  const logs = state.logs.filter((log) => log.id !== id);
  const locks = (state.shareLocks ?? []).filter((l) => l.id !== id);
  return logs.length === state.logs.length && locks.length === (state.shareLocks ?? []).length ? state : { ...state, logs, shareLocks: locks };
}

/** «Khôi phục dữ liệu demo»: the initial data, keeping every live share lock (UX-003-b). */
export function resetDemoDataInAppState(state: PersistedAppState, initial: PersistedAppState, nowMs?: number): PersistedAppState {
  return keepingShareLocks(state, initial, nowMs);
}
