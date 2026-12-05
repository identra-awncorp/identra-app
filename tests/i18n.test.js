const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { describe, it } = require('node:test');

const { translate } = require('../.tmp-test/src/native/i18n');
const viModule = require('../.tmp-test/src/native/i18n/locales/vi');
const enModule = require('../.tmp-test/src/native/i18n/locales/en');
const vi = viModule.default ?? viModule.vi;
const en = enModule.default ?? enModule.en;

const workspaceRoot = path.resolve(__dirname, '..');

function flattenKeys(value, prefix = '') {
  return Object.entries(value).flatMap(([key, child]) => {
    const nextKey = prefix ? `${prefix}.${key}` : key;
    return child && typeof child === 'object' && !Array.isArray(child)
      ? flattenKeys(child, nextKey)
      : [nextKey];
  });
}

function listSourceFiles(directory) {
  const entries = fs.readdirSync(directory, { withFileTypes: true });
  return entries.flatMap((entry) => {
    const fullPath = path.join(directory, entry.name);
    const relativePath = path.relative(workspaceRoot, fullPath).replace(/\\/g, '/');

    if (entry.isDirectory()) {
      if (['node_modules', '.git', '.expo', '.tmp-test', 'assets'].includes(entry.name)) return [];
      if (relativePath.includes('/data/demo') || relativePath.includes('/i18n/locales')) return [];
      return listSourceFiles(fullPath);
    }

    return /\.(ts|tsx)$/.test(entry.name) ? [fullPath] : [];
  });
}

describe('i18n translate', () => {
  it('reads nested translations by dot key', () => {
    assert.equal(translate('vi', 'common.appName'), 'Identra');
    assert.equal(translate('en', 'common.search'), 'Search');
  });

  it('interpolates provided params and keeps missing placeholders visible', () => {
    assert.equal(translate('vi', 'newsFeedSearch.filter.addInterest', { interest: 'AI' }), 'Thêm "AI"');
    assert.equal(translate('vi', 'newsFeedSearch.filter.addInterest'), 'Thêm "{{interest}}"');
    assert.equal(translate('en', 'newsFeedSearch.filter.addInterest', { interest: 'AI' }), 'Add "AI"');
  });

  it('falls back to the key when a translation is missing', () => {
    assert.equal(translate('vi', 'missing.translation.key'), 'missing.translation.key');
  });

  it('keeps Vietnamese and English locale keys in sync', () => {
    const viKeys = flattenKeys(vi).sort();
    const enKeys = flattenKeys(en).sort();

    assert.deepEqual(enKeys, viKeys);
  });

  it('has locale entries for every statically referenced translation key', () => {
    const localeKeys = new Set(flattenKeys(vi));
    const files = [
      ...listSourceFiles(path.join(workspaceRoot, 'app')),
      ...listSourceFiles(path.join(workspaceRoot, 'src', 'native')),
    ];
    const missing = [];

    for (const file of files) {
      const relativePath = path.relative(workspaceRoot, file).replace(/\\/g, '/');
      const source = fs.readFileSync(file, 'utf8');
      const patterns = [
        /\bt\(\s*['"`]([^'"`]+)['"`]/g,
        /\btranslate\(\s*[^,]+,\s*['"`]([^'"`]+)['"`]/g,
      ];

      for (const pattern of patterns) {
        for (const match of source.matchAll(pattern)) {
          const key = match[1];
          if (key.includes('${')) continue;
          if (!localeKeys.has(key)) missing.push(`${relativePath}: ${key}`);
        }
      }
    }

    assert.deepEqual(missing, []);
  });

  it('defines credential status labels used by dynamic status keys', () => {
    assert.equal(translate('vi', 'common.status.verified'), 'Hợp lệ');
    assert.equal(translate('vi', 'common.status.pending'), 'Đang chờ xác nhận');
    assert.equal(translate('vi', 'common.status.expired'), 'Đã hết hạn');
    assert.equal(translate('en', 'common.status.verified'), 'Valid');
    assert.equal(translate('en', 'common.status.pending'), 'Pending confirmation');
    assert.equal(translate('en', 'common.status.expired'), 'Expired');
    assert.equal(translate('vi', 'common.status.revoked'), 'Đã thu hồi');
    assert.equal(translate('vi', 'common.status.suspended'), 'Đang tạm dừng');
    assert.equal(translate('vi', 'common.status.unknown'), 'Chưa kiểm tra được trạng thái');
    assert.equal(translate('en', 'common.status.unknown'), 'Status could not be checked');
  });

  it('UX-004: the retired names of the approved terms table do not come back in the app copy', () => {
    const texts = (locale) => flattenKeys(locale).map((key) => key.split('.').reduce((node, part) => node[part], locale)).filter((v) => typeof v === 'string');
    const banned = {
      vi: [/tạm ngưng/, /[Đđ]ã bị thu hồi/, /Đã được Identra xác nhận/, /[Bb]ên yêu cầu/, /[Bb]ên xác minh/, /Không qua kiểm tra/, /Chưa kiểm được/, /Mã nơi cấp/,
        /Kiểm tra lần cuối/, /chứng nhận số/, /danh sách đơn vị/, /Khôi phục giấy tờ/, /SSI/, /\bChat\b/, /Gửi lại(?! mã| sau)/],
      en: [/digital ID/, /[Rr]equester/, /Send again/, /SSI/, /Confirmed by Identra/, /Failed its checks/, /Status not checked yet/, /Restore documents/],
    };
    for (const [name, locale] of [['vi', vi], ['en', en]]) {
      for (const text of texts(locale)) for (const re of banned[name]) assert.equal(re.test(text), false, `${name}: ${re} in "${text}"`);
    }
    assert.equal(translate('vi', 'wallet.restore.headerTitle'), 'Xin cấp lại giấy tờ');
    assert.equal(translate('en', 'wallet.restore.headerTitle'), 'Ask for your documents again');
    assert.equal(translate('vi', 'wallet.present.sendAgain'), 'Chia sẻ lại');
    assert.equal(translate('vi', 'wallet.detail.checkedOn', { date: 'X' }), 'Lần kiểm tra gần nhất ngày X');
    assert.equal(translate('vi', 'wallet.detail.recentShares'), 'Lịch sử chia sẻ');
    assert.equal(translate('vi', 'common.status.invalid'), 'Không hợp lệ');
    assert.equal(translate('vi', 'wallet.trustPath.issuerId', { id: 'X' }), 'Mã định danh nơi cấp X');
  });

  it('labels every QR scan kind used by the scan history', () => {
    for (const kind of ['identra', 'expired-identra', 'invalid-identra', 'credential-offer', 'presentation-request', 'invalid-wallet-request', 'url', 'text']) {
      for (const locale of ['vi', 'en']) {
        const key = `activityLogs.scanQrKinds.${kind}`;
        assert.notEqual(translate(locale, key), key, `${locale} ${kind}`);
      }
    }
  });
});
