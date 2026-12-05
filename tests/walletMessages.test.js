const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { describe, it } = require('node:test');

const { ErrorCodes } = require('@identra/sdk-core');
const { WalletErrorCodes } = require('@identra/sdk-app');
const { checkSentenceKeys, failedCheckKey, failureCodeOfError, failureSentenceKeys, failureView, MAYBE_SENT_CODES, presentationFailureView, presentationSentenceKeys } = require('../.tmp-test/src/native/domain/wallet/walletMessages');
const { PINNED_ROOT_CERTIFICATES_BASE64 } = require('../.tmp-test/src/native/domain/wallet/pinnedRoots');
const { translate } = require('../.tmp-test/src/native/i18n');
const viModule = require('../.tmp-test/src/native/i18n/locales/vi');
const enModule = require('../.tmp-test/src/native/i18n/locales/en');

const CHECK_IDS = ['query', 'structure', 'algorithm', 'certificate_chain', 'did_resolution', 'signature', 'validity_time', 'credential_type', 'issuer_trust', 'status', 'holder_binding', 'product_chain', 'chain_format', 'chain_signatures', 'chain_validity', 'chain_constraints', 'leaf_key', 'issuer_uri'];
const APP_CODES = ['DEVICE_UNSUPPORTED', 'DATABASE_TOO_NEW'];
/** Being added to the SDK (until then the app keeps its own entry; a Set, so it is not counted twice once it lands). */
const PENDING_SDK_CODES = ['TX_CODE_REQUIRED'];
const ALL_CODES = [...new Set([...Object.values(ErrorCodes), ...APP_CODES, ...PENDING_SDK_CODES])];
/** Whitepaper rule: none of these may reach a person. */
const TECHNICAL = /sd-jwt|\bjwt\b|nonce|certificate|chứng thư|status ?list|did:|\bvct\b|openid|token|x509|hash|thumbprint|\bcnf\b|disclosure/i;
const TECHNICAL_CASED = /\bDID\b|\bVC\b|[A-Z]{3,}_[A-Z_]+/;
const UX004_APPROVED_TERMS = new Set(['wallet.trustPath.x509', 'wallet.trustPath.x509Body', 'wallet.trustPath.fullIdLabel']);

const flatten = (tree, prefix = '') =>
  Object.entries(tree).flatMap(([k, v]) => (v && typeof v === 'object' ? flatten(v, `${prefix}${k}.`) : [[`${prefix}${k}`, v]]));

describe('wallet code → sentence tables', () => {
  it('cover every SDK error code, every wallet code, the app codes and every check, in vi and en', () => {
    assert.deepEqual(Object.keys(failureSentenceKeys).sort(), [...ALL_CODES].sort());
    for (const code of Object.values(WalletErrorCodes)) assert.ok(failureSentenceKeys[code], code);
    assert.deepEqual(Object.keys(checkSentenceKeys).sort(), [...CHECK_IDS].sort());
    for (const key of [...Object.values(failureSentenceKeys), ...Object.values(checkSentenceKeys)]) {
      for (const locale of ['vi', 'en']) {
        const text = translate(locale, key);
        assert.notEqual(text, key, `${locale}: ${key} is missing`);
        assert.ok(text.length > 10, `${locale}: ${key} is not a sentence`);
      }
    }
  });

  it('words the DID trust path (ADR-0020): its new check and code, and CertNet where the X.509 sentence names Identra\'s list', () => {
    assert.ok(ErrorCodes.DID_RESOLUTION_UNAVAILABLE, 'the SDK code this test is about');
    const vi = (key) => translate('vi', key);
    assert.equal(vi(checkSentenceKeys.did_resolution), 'Không xác minh được nơi cấp qua CertNet.');
    const unavailable = failureView('DID_RESOLUTION_UNAVAILABLE', [{ id: 'did_resolution', ok: false, code: 'DID_RESOLUTION_UNAVAILABLE' }]);
    assert.deepEqual([unavailable.action, vi(unavailable.sentenceKey)], ['retry', 'CertNet chưa trả lời nên ví chưa xác minh được nơi cấp. Hãy thử lại khi có mạng.']);
    assert.equal(presentationFailureView('DID_RESOLUTION_UNAVAILABLE', 'resolve').sentenceKey, 'wallet.presentErrors.other');

    const x509 = (failed) => [{ id: 'certificate_chain', ok: true, code: null }, failed];
    const did = (failed) => [{ id: 'did_resolution', ok: true, code: null }, failed];
    const untrusted = { id: 'issuer_trust', ok: false, code: 'ISSUER_NOT_TRUSTED' };
    const tirDown = { id: 'issuer_trust', ok: false, code: 'TRUST_LIST_UNAVAILABLE' };
    // X.509 unchanged.
    assert.equal(failureView('CREDENTIAL_INVALID', x509(untrusted)).detailKey, 'wallet.errors.ISSUER_NOT_TRUSTED');
    assert.equal(failedCheckKey(x509(tirDown)), 'wallet.errors.TRUST_LIST_UNAVAILABLE');
    // DID path: CertNet, never "Identra's list".
    assert.equal(failureView('CREDENTIAL_INVALID', did(untrusted)).detailKey, 'wallet.didPath.ISSUER_NOT_TRUSTED');
    assert.equal(failedCheckKey(did(tirDown)), 'wallet.didPath.TRUST_LIST_UNAVAILABLE');
    assert.equal(failedCheckKey([{ id: 'did_resolution', ok: false, code: 'DID_RESOLUTION_UNAVAILABLE' }, { id: 'signature', ok: false, code: 'SKIPPED', skipped: true }]), 'wallet.didPath.DID_RESOLUTION_UNAVAILABLE');
    for (const locale of ['vi', 'en']) {
      for (const key of ['wallet.didPath.ISSUER_NOT_TRUSTED', 'wallet.didPath.TRUST_LIST_UNAVAILABLE', 'wallet.didPath.DID_RESOLUTION_UNAVAILABLE', 'wallet.didPath.DID_RESOLUTION_FAILED', 'wallet.checks.did_resolution']) {
        const text = translate(locale, key);
        assert.match(text, /CertNet/, `${locale}: ${key}`);
        assert.equal(/Identra/.test(text), false, `${locale}: ${key} names Identra`);
      }
    }
    assert.equal(failedCheckKey(null), null);
  });

  it('says a CertNet issuer cannot be received yet in its own words, without blaming the QR code or offering a retry', () => {
    assert.ok(ErrorCodes.TRUST_PATH_UNSUPPORTED, 'the SDK code this test is about');
    for (const locale of ['vi', 'en']) {
      const view = failureView('TRUST_PATH_UNSUPPORTED');
      const [title, sentence] = [translate(locale, view.titleKey), translate(locale, view.sentenceKey)];
      assert.match(sentence, /CertNet/);
      assert.notEqual(sentence, translate(locale, failureView('OFFER_INVALID').sentenceKey));
      assert.notEqual(title, translate(locale, failureView('OFFER_INVALID').titleKey));
      assert.equal(/retry|try again|thử lại/i.test(`${title} ${sentence}`), false, `${locale}: no retry`);
    }
    assert.equal(failureView('TRUST_PATH_UNSUPPORTED').action, 'scan-again');
    assert.equal(translate('vi', failureView('TRUST_PATH_UNSUPPORTED').titleKey), 'Ví chưa nhận được giấy tờ này');
    assert.equal(translate('en', failureView('TRUST_PATH_UNSUPPORTED').titleKey), 'This wallet cannot receive this document yet');
    assert.equal(translate('vi', 'wallet.errors.OFFER_INVALID'), 'Đây không phải mã nhận giấy tờ mà ví dùng được. Hãy quét đúng mã QR do nơi cấp đưa.', 'OFFER_INVALID means only "not a valid offer"');
    assert.equal(presentationFailureView('TRUST_PATH_UNSUPPORTED', 'resolve').sentenceKey, 'wallet.presentErrors.other');
  });

  it('labels the web address of a nameless CertNet sender as the sending server, not the issuer (UX-038-b)', () => {
    assert.equal(translate('vi', 'wallet.receive.senderLabel'), 'Máy chủ gửi');
    assert.equal(translate('en', 'wallet.receive.senderLabel'), 'Sending server');
    assert.notEqual(translate('vi', 'wallet.receive.senderLabel'), translate('vi', 'wallet.receive.issuerLabel'));
  });

  it('says what is known when a CertNet issuer cannot be received: the issuer\'s own statement, never that it is registered or that the QR code is fine', () => {
    const view = failureView('TRUST_PATH_UNSUPPORTED');
    const [vi, en] = ['vi', 'en'].map((l) => translate(l, view.sentenceKey));
    assert.equal(vi, 'Nơi cấp cho biết giấy tờ của họ được kiểm tra qua CertNet, theo cách mà phiên bản ứng dụng này không dùng, nên ví này không nhận được giấy tờ này. Hãy cập nhật ứng dụng Identra, hoặc hỏi trường.');
    assert.equal(en, 'The issuer says its documents are checked through CertNet in a way this version of the app does not use, so this wallet cannot receive this document. Update the Identra app, or ask the school.');
    for (const text of [vi, en]) assert.equal(/đăng ký|registered|QR/i.test(text), false, text);
  });

  it('never words a certificate-path failure with CertNet, in any build: CertNet sentences need the SDK\'s DID-path checks', () => {
    const x509Checks = (code) => [{ id: 'structure', ok: true, code: null }, { id: 'certificate_chain', ok: true, code: null }, { id: 'issuer_trust', ok: false, code }];
    // TRUST_PATH_UNSUPPORTED is only ever an offer that declares a CertNet issuer: it names CertNet by design.
    for (const code of ALL_CODES.filter((c) => c !== 'TRUST_PATH_UNSUPPORTED')) {
      const keys = [failureView(code).sentenceKey, failureView(code, x509Checks(code)).sentenceKey, failureView('CREDENTIAL_INVALID', x509Checks(code)).detailKey, failedCheckKey(x509Checks(code))];
      for (const key of keys.filter(Boolean)) {
        for (const locale of ['vi', 'en']) assert.equal(/CertNet/.test(translate(locale, key)), false, `${code} ${locale}: ${key}`);
      }
    }
    // With the DID path's checks the same codes do name CertNet.
    const didChecks = [{ id: 'did_resolution', ok: false, code: 'DID_RESOLUTION_FAILED' }];
    assert.match(translate('vi', failureView('CREDENTIAL_INVALID', didChecks).detailKey), /CertNet/);
  });

  it('never shows a technical term or a raw code anywhere in the wallet and backup copy', () => {
    for (const mod of [viModule, enModule]) {
      const locale = mod.default ?? mod.vi ?? mod.en;
      const copy = [...flatten(locale.wallet, 'wallet.'), ...flatten(locale.settings.backup, 'settings.backup.'), ...flatten(locale.identity.detail.statuses, 'statuses.')];
      // UX-004 (approved terms table): these three labels carry the approved names "chứng thư số" / "digital certificate" and "Decentralized ID (DID)".
      for (const [key, text] of copy) if (!UX004_APPROVED_TERMS.has(key)) assert.equal(TECHNICAL.test(text) || TECHNICAL_CASED.test(text), false, `${key}: "${text}"`);
    }
  });

  it('gives sharing its own complete table, worded about the requester and delivery, never the issuer', () => {
    assert.deepEqual(Object.keys(presentationSentenceKeys).sort(), [...ALL_CODES].sort());
    const vi = (key) => translate('vi', key);
    for (const key of new Set(Object.values(presentationSentenceKeys))) {
      for (const locale of ['vi', 'en']) assert.notEqual(translate(locale, key), key, `${locale}: ${key} is missing`);
    }
    // A bad request is about the requester's code: never "the issuer's signature", never "altered".
    for (const code of ['CERT_EXPIRED', 'ALG_NOT_ALLOWED', 'REQUEST_INVALID']) {
      const view = presentationFailureView(code, 'resolve');
      assert.equal(vi(view.sentenceKey), 'Mã của bên kiểm tra không hợp lệ. Giấy tờ của bạn không bị ảnh hưởng và chưa có gì được gửi.', code);
      assert.equal(vi(view.titleKey), 'Mã này không dùng được', code);
    }
    // A code that may be forged says not to share through it (UX-037), and differs from the plain "bad code" text.
    for (const code of ['SIGNATURE_INVALID', 'CERT_CHAIN_UNTRUSTED', 'CLIENT_ID_MISMATCH']) {
      const view = presentationFailureView(code, 'resolve');
      assert.equal(vi(view.sentenceKey), 'Không xác nhận được đây là mã của bên kiểm tra. Đừng chia sẻ giấy tờ qua mã này. Chưa có gì được gửi.', code);
      assert.equal(translate('en', view.sentenceKey), 'We could not confirm this code is from the verifier. Do not share documents through it. Nothing has been sent.', code);
      assert.equal(vi(view.titleKey), 'Mã này không dùng được', code);
      assert.notEqual(view.action, 'retry', `${code}: the button stays "scan their code again"`);
    }
    for (const code of Object.keys(presentationSentenceKeys)) {
      for (const stage of ['resolve', 'submit']) {
        const view = presentationFailureView(code, stage);
        // UX-004: the approved CertNet description names "nơi cấp" (it says what CertNet is, not that the issuer is at fault).
        const text = `${vi(view.titleKey)} ${vi(view.sentenceKey)}`.replace('CertNet (sổ đăng ký nơi cấp, bản thử nghiệm)', 'CertNet');
        assert.equal(/nơi cấp|bị sửa/.test(text) && !['KEY_INVALIDATED', 'KEY_NOT_FOUND'].includes(code), false, `${stage} ${code}: "${text}"`);
      }
    }
    // After "Chia sẻ": delivery, and a way forward.
    const lost = presentationFailureView('NETWORK_ERROR', 'submit');
    assert.equal(vi(lost.sentenceKey), 'Có thể bên kiểm tra chưa nhận được. Hãy quét lại mã của họ để chia sẻ lại.');
    assert.equal(lost.action, 'scan-again');
    const refused = presentationFailureView('VERIFIER_ERROR', 'submit');
    assert.equal(/chưa nhận được câu trả lời/.test(vi(refused.sentenceKey)), false, 'the request reached them');
    assert.match(vi(refused.sentenceKey), /quét lại mã của họ/);
    assert.equal(refused.action, 'scan-again');
    // Before anything is sent the same codes say nothing was sent.
    assert.match(vi(presentationFailureView('NETWORK_ERROR', 'resolve').sentenceKey), /Chưa có gì được gửi/);
  });

  it('titles each sharing failure by what happened: "try when online" only for the network and the trust list', () => {
    const vi = (code, stage) => translate('vi', presentationFailureView(code, stage).titleKey);
    for (const code of ['TRUST_LIST_UNAVAILABLE', 'NETWORK_ERROR']) assert.match(vi(code, 'resolve'), /khi có mạng/, code);
    for (const code of ['DEVICE_LOCKED', 'USER_CANCELLED', 'STORAGE_ERROR', 'VERIFIER_ERROR', 'KEY_INVALIDATED']) {
      for (const stage of ['resolve', 'submit']) assert.equal(/khi có mạng/.test(vi(code, stage)), false, `${stage} ${code}`);
    }
    assert.equal(vi('DEVICE_LOCKED', 'resolve'), 'Điện thoại đang khóa');
    assert.equal(vi('USER_CANCELLED', 'submit'), 'Bạn đã hủy xác thực');
    assert.equal(vi('VERIFIER_ERROR', 'submit'), 'Có thể đã gửi');
  });

  it('words a verifier that could not reach CertNet after sharing: its own title and sentence, a retry, never "maybe sent"', () => {
    const view = presentationFailureView('DID_RESOLUTION_UNAVAILABLE', 'submit');
    assert.deepEqual([view.code, view.action, view.titleKey, view.sentenceKey], ['DID_RESOLUTION_UNAVAILABLE', 'retry', 'wallet.presentTitles.notCheckedYet', 'wallet.presentErrors.submit.DID_RESOLUTION_UNAVAILABLE']);
    assert.equal(MAYBE_SENT_CODES.has('DID_RESOLUTION_UNAVAILABLE'), false);
    assert.equal(translate('vi', view.titleKey), 'Bên kiểm tra chưa kiểm tra được giấy tờ — thử lại sau');
    assert.match(translate('vi', view.sentenceKey), /đã nhận thông tin bạn gửi\. Họ cho biết chưa kiểm tra được vì chưa liên hệ được CertNet.*Sau ít phút, bấm Chia sẻ lại để chia sẻ lại đúng những thông tin này/);
    assert.match(translate('en', view.sentenceKey), /received what you sent\. They say they could not check it yet because they could not reach CertNet.*tap Share again to share exactly the same/);
    // The wallet has only the requester's word for why: never stated as a fact.
    assert.equal(/vì họ chưa liên hệ|because it could not reach/.test(`${translate('vi', view.sentenceKey)} ${translate('en', view.sentenceKey)}`), false);
    assert.notEqual(translate('en', view.titleKey), view.titleKey);
    // Before "Chia sẻ" the code keeps its generic sentence; "check later" says the requester could not be checked, which is not this.
    assert.equal(presentationFailureView('DID_RESOLUTION_UNAVAILABLE', 'resolve').sentenceKey, 'wallet.presentErrors.other');
  });

  it('after a delivered share, a key failure on the resend keeps its own message (request the document again), not "the request is closed"', () => {
    for (const code of ['KEY_INVALIDATED', 'KEY_NOT_FOUND']) {
      const view = presentationFailureView(code, 'submit', { delivered: true });
      assert.deepEqual([view.action, view.titleKey, view.sentenceKey], ['request-again', 'wallet.failureTitles.requestAgain', `wallet.errors.${code}`], code);
    }
    // Anything else after a delivery is the closed request, at resolve too (the same QR with its sends used up).
    for (const stage of ['submit', 'resolve']) {
      const closed = presentationFailureView('REQUEST_INVALID', stage, { delivered: true });
      assert.deepEqual([closed.action, closed.titleKey, closed.sentenceKey], ['scan-again', 'wallet.presentTitles.requestClosed', 'wallet.presentErrors.afterDelivered'], stage);
    }
  });

  it('LG-30 / LG-17: a request the verifier no longer serves says "answered or expired, nothing new was sent"; another response answering it says what was sent was not used', () => {
    const vi = (view) => translate('vi', view.sentenceKey);
    assert.equal(vi(presentationFailureView('REQUEST_EXPIRED', 'resolve')), 'Yêu cầu này đã được trả lời hoặc đã hết hạn. Chưa có gì mới được gửi.');
    assert.equal(vi(presentationFailureView('REQUEST_ANSWERED', 'submit')), 'Yêu cầu này đã được trả lời trước đó (có thể từ một điện thoại khác). Thông tin bạn gửi lần này không được dùng.');
    assert.equal(translate('vi', presentationFailureView('REQUEST_ANSWERED', 'submit').titleKey), 'Yêu cầu đã được trả lời');
    assert.equal(MAYBE_SENT_CODES.has('REQUEST_ANSWERED'), false, 'it is an answer: not "maybe sent"');
    // Even after an earlier send that may have arrived, never "the requester has what you sent".
    assert.equal(presentationFailureView('REQUEST_ANSWERED', 'submit', { delivered: true }).sentenceKey, 'wallet.presentErrors.REQUEST_ANSWERED');
    for (const locale of ['vi', 'en']) for (const k of ['wallet.presentErrors.REQUEST_ANSWERED', 'wallet.presentTitles.requestAnswered', 'wallet.errors.REQUEST_ANSWERED']) assert.notEqual(translate(locale, k), k, `${locale} ${k}`);
  });

  it('asks for the PIN when the SDK says one is needed and none was given', () => {
    const view = failureView('TX_CODE_REQUIRED');
    assert.equal(view.action, 'retry-pin');
    assert.equal(translate('vi', view.titleKey), 'Cần nhập mã PIN');
    assert.match(translate('vi', view.sentenceKey), /Nhập mã PIN/);
  });

  it('maps each wallet code to the action a person can take', () => {
    const expect = {
      TX_CODE_WRONG: 'retry-pin',
      OFFER_EXPIRED: 'contact-issuer',
      OFFER_INVALID: 'scan-again',
      TRUST_PATH_UNSUPPORTED: 'scan-again',
      URL_NOT_ALLOWED: 'scan-again',
      NETWORK_ERROR: 'retry',
      CREDENTIAL_INVALID: 'contact-issuer',
      STORAGE_ERROR: 'retry',
      KEY_INVALIDATED: 'request-again',
      KEY_NOT_FOUND: 'request-again',
      USER_CANCELLED: 'retry',
      DEVICE_LOCKED: 'retry',
      CREDENTIAL_NOT_FOUND: 'close',
    };
    for (const [code, action] of Object.entries(expect)) assert.equal(failureView(code).action, action, code);
    assert.equal(translate('vi', failureView('TX_CODE_WRONG').titleKey), 'Mã PIN chưa đúng');
    // Remaining attempts are unknown: the sentence must not invent a number.
    assert.equal(/\d/.test(translate('vi', failureView('TX_CODE_WRONG').sentenceKey)), false);
    assert.equal(translate('vi', failureView('KEY_INVALIDATED').sentenceKey), 'Khóa bảo vệ giấy tờ này không còn dùng được sau khi bạn đổi vân tay/khuôn mặt. Hãy xin cấp lại.');
  });

  it('names the first failed check of an invalid credential in plain words', () => {
    const checks = [
      { id: 'structure', ok: true, code: null },
      { id: 'certificate_chain', ok: false, code: null, skipped: true },
      { id: 'issuer_trust', ok: false, code: 'ISSUER_NOT_TRUSTED' },
      { id: 'status', ok: false, code: 'STATUS_UNAVAILABLE' },
    ];
    const view = failureView('CREDENTIAL_INVALID', checks);
    assert.equal(translate('vi', view.sentenceKey), 'Giấy tờ nhận được không qua được kiểm tra nên chưa được lưu.');
    assert.equal(view.detailKey, 'wallet.errors.ISSUER_NOT_TRUSTED');
    assert.equal(failureView('CREDENTIAL_INVALID', [{ id: 'signature', ok: false, code: null }]).detailKey, 'wallet.checks.signature');
    assert.equal(failureView('CREDENTIAL_INVALID').detailKey, null);
    assert.equal(failureView('OFFER_EXPIRED', checks).detailKey, null);
  });

  it('turns unknown codes and thrown errors into safe codes', () => {
    assert.equal(failureView('SOMETHING_NEW').code, 'STORAGE_ERROR');
    assert.equal(failureView(undefined).code, 'STORAGE_ERROR');
    // SecretStorageError / WalletKeyError codes, mapped as the SDK maps them.
    assert.equal(failureCodeOfError(Object.assign(new Error('x'), { code: 'LOCKED' })), 'DEVICE_LOCKED');
    assert.equal(failureCodeOfError(Object.assign(new Error('x'), { code: 'CANCELLED' })), 'USER_CANCELLED');
    assert.equal(failureCodeOfError(Object.assign(new Error('x'), { code: 'KEY_INVALIDATED' })), 'KEY_INVALIDATED');
    assert.equal(failureCodeOfError(Object.assign(new Error('x'), { code: 'QUERY_FAILED' })), 'STORAGE_ERROR');
    assert.equal(failureCodeOfError(Object.assign(new Error('x'), { code: 'SCHEMA_TOO_NEW' })), 'DATABASE_TOO_NEW');
    assert.equal(failureView('DATABASE_TOO_NEW').action, 'close');
    assert.equal(failureCodeOfError(null), 'STORAGE_ERROR');
  });
});

describe('pinned Identra root', () => {
  // Vendored: the SHA-256 of the DEMO Root CA the website publishes (identra-website/src/identra/trust/root-ca.pem).
  const DEMO_ROOT_SHA256 = 'ad70fa54b54db1824ecec3118bf1dd0eeb10d653244571a80645aec0454b99b5';
  const sha = (der) => createHash('sha256').update(der).digest('hex');
  const websitePem = path.resolve(__dirname, '../../identra-website/src/identra/trust/root-ca.pem');

  it('is the DEMO root, as an array ready for a rollover', () => {
    assert.ok(Array.isArray(PINNED_ROOT_CERTIFICATES_BASE64) && PINNED_ROOT_CERTIFICATES_BASE64.length >= 1);
    assert.equal(sha(Buffer.from(PINNED_ROOT_CERTIFICATES_BASE64[0], 'base64')), DEMO_ROOT_SHA256);
  });

  it('still matches the file the website publishes', { skip: !fs.existsSync(websitePem) && 'identra-website is not checked out next to the app' }, () => {
    const pem = fs.readFileSync(websitePem, 'utf8');
    assert.equal(sha(Buffer.from(/-----BEGIN CERTIFICATE-----([\s\S]+?)-----END/.exec(pem)[1].replace(/\s+/g, ''), 'base64')), DEMO_ROOT_SHA256);
  });
});
