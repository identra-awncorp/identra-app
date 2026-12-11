// ADR-0020 decision 13: the name a recognising body wrote on CertNet for a DID-path issuer, and the
// rules for showing it: always with the complete identifier, only for a document whose state allows
// it, never from the issuer's own metadata or the credential, never remembered by the wallet.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { describe, it } = require('node:test');

const { VCT } = require('@identra/sdk-core');
const { detailReducer, initialDetailState, initialReceiveState, receiveReducer } = require('../.tmp-test/src/native/domain/wallet/walletFlows');
const { credentialDetailView, credentialListItems, issuerLines, issuerViewOf, NAME_STATES, offerView, verifierLines } = require('../.tmp-test/src/native/domain/wallet/walletViews');
const { documentChoices } = require('../.tmp-test/src/native/domain/wallet/presentationFlow');
const { withIssuerNames } = require('../.tmp-test/src/native/domain/wallet/walletContainer');
const { failureView } = require('../.tmp-test/src/native/domain/wallet/walletMessages');
const { translate } = require('../.tmp-test/src/native/i18n');

const ISS = 'https://api-identra.awncorp.vn/issuers/truong-mau';
const ID = '5e8a1c9f03b7d246';
const DID = `did:certnet:mainnet:${ID}`;
const NAME = 'Trường Đại học Bách khoa Hà Nội';
// Exactly 120 characters (the SDK's ceiling): with spaces, and in one piece.
const LONG = 'Trung tâm Khảo thí và Đánh giá Chất lượng Giáo dục thuộc Đại học Quốc gia Thành phố Hồ Chí Minh, phân hiệu Đồng Nai (DN)';
const UNBROKEN = [...'TrườngĐạiHọcBáchKhoaHàNộiKhoaCôngNghệThôngTin'.repeat(3)].slice(0, 120).join('');
const t = (key, params) => translate('vi', key, params);

const row = (extra = {}) => ({ id: 'd', vct: VCT.diploma, issuerUri: ISS, issuerName: null, trustPath: 'did', issuerDid: DID, status: 'valid', statusCheckedAt: '2026-11-25T00:00:00Z', createdAt: '2026-11-24T00:00:00Z', ...extra });
const details = (extra = {}) => ({ ...row(), iat: 1, claims: {}, ...extra });
const kinds = (lines) => lines.map((l) => l.kind);

describe('the CertNet name of a DID-path issuer: what the screens show', () => {
  it('a name is shown with a note on who wrote it AND the complete identifier', () => {
    const view = credentialDetailView(details({ issuerDisplayName: NAME }), 'vi');
    const lines = issuerLines(view, t);
    assert.deepEqual(kinds(lines), ['name', 'note', 'issuer']);
    assert.deepEqual(lines.map((l) => l.text), [NAME, 'Tên do bên công nhận ghi trên CertNet', `Mã định danh nơi cấp ${ID}`]);
    assert.equal(view.issuerDid, DID, 'the complete DID stays in the view');
  });

  it('keeps a 64-character identifier complete beside a 120-character name, and never shortens the name', () => {
    const longId = 'truongdaihocbachkhoahanoi0f3a9c4be17d52806ad4e9b1c37f5a28e0b6d49';
    assert.equal(longId.length, 64);
    for (const name of [LONG, UNBROKEN]) {
      assert.equal([...name].length, 120);
      const lines = issuerLines(credentialDetailView(details({ issuerDid: `did:certnet:mainnet:${longId}`, issuerDisplayName: name }), 'vi'), t);
      assert.deepEqual(lines.map((l) => l.text), [name, 'Tên do bên công nhận ghi trên CertNet', `Mã định danh nơi cấp ${longId}`]);
    }
  });

  it('with no name the issuer line is exactly the identifier line of before, with no placeholder', () => {
    for (const value of [null, undefined, '', '   ', 42, {}]) {
      const view = credentialDetailView(details({ issuerDisplayName: value }), 'vi');
      assert.equal(view.issuerDisplayName, null, JSON.stringify(value));
      assert.deepEqual(issuerLines(view, t), [{ kind: 'issuer', text: `Mã định danh nơi cấp ${ID}` }]);
    }
    // A summary of the list never carries one (the list asks CertNet nothing).
    assert.deepEqual(issuerLines(credentialListItems([row()], 'vi')[0], t), [{ kind: 'issuer', text: `Mã định danh nơi cấp ${ID}` }]);
  });

  it('shows no name for a document that failed its checks, is revoked, suspended or expired, or whose state is not read yet', () => {
    assert.deepEqual([...NAME_STATES], ['verified', 'unknown']);
    // The SDK answers with the name whenever the issuer is still recognised, even when the document itself failed.
    for (const status of ['invalid', 'revoked', 'suspended']) {
      const view = credentialDetailView(details({ status, issuerDisplayName: NAME }), 'vi');
      assert.equal(view.issuerDisplayName, null, status);
      assert.deepEqual(kinds(issuerLines(view, t)), ['issuer'], status);
    }
    for (const status of ['valid', 'unavailable', 'unknown', null]) {
      assert.equal(credentialDetailView(details({ status, issuerDisplayName: NAME }), 'vi').issuerDisplayName, NAME, String(status));
    }
    // The share consent: the state of each document is the screen's own; a state not read yet shows no name.
    const request = { matches: [{ credentialId: 'd', vct: VCT.diploma, issuerName: null, trustPath: 'did', issuerDid: DID, issuerDisplayName: NAME, claimSets: [] }] };
    const named = (statuses) => documentChoices(request, { d: ISS }, 'vi', statuses)[0].issuerDisplayName;
    assert.equal(named({ d: 'verified' }), NAME);
    assert.equal(named({ d: 'unknown' }), NAME);
    for (const status of ['invalid', 'revoked', 'suspended', 'expired', 'pending']) assert.equal(named({ d: status }), null, status);
    assert.equal(named({}), null, 'state not read yet');
    assert.equal(documentChoices(request, { d: ISS }, 'vi')[0].issuerDisplayName, null);
    // The received screen: valid or not checked yet only.
    assert.equal(issuerViewOf({ ...row(), issuerDisplayName: NAME, status: 'verified' }, 'vi').issuerDisplayName, NAME);
    assert.equal(issuerViewOf({ ...row(), issuerDisplayName: NAME }, 'vi').issuerDisplayName, null, 'no state given');
  });

  it('never takes a name from the issuer\'s own metadata, the trust list, the known-issuer table or the offer', () => {
    // The SDK's issuerName is the trust list\'s (null on the DID path); even a wrong one is not the CertNet name.
    const view = credentialDetailView(details({ issuerName: 'Tên tự khai', issuerDisplayName: null }), 'vi');
    assert.equal(view.issuerDisplayName, null);
    assert.deepEqual(issuerLines(view, t), [{ kind: 'issuer', text: `Mã định danh nơi cấp ${ID}` }]);
    const request = { matches: [{ credentialId: 'd', vct: VCT.diploma, issuerName: 'Tên tự khai', trustPath: 'did', issuerDid: DID, claimSets: [] }] };
    assert.equal(documentChoices(request, { d: ISS }, 'vi', { d: 'verified' })[0].issuerDisplayName, null);
    // The offer's own display name never becomes the name of the received document.
    const offer = { issuerUri: ISS, issuerDid: DID, issuerDisplay: [{ name: 'Tên tự khai', locale: 'vi' }], configuration: { vct: VCT.diploma }, txCode: null, codeRedeemed: false };
    assert.equal(offerView(offer, 'vi').issuerName, null);
    let s = receiveReducer(receiveReducer(initialReceiveState, { type: 'device-checked', ready: true }), { type: 'resolved', result: { ok: true, offer } });
    s = receiveReducer(receiveReducer(s, { type: 'submit' }), { type: 'accepted', result: { ok: true, credentialId: 'c', vct: VCT.diploma, issuerName: 'Tên tự khai', issuerDid: DID, status: 'valid' } });
    assert.deepEqual([s.phase, s.issuerName, s.issuerDisplayName], ['received', null, null]);
    assert.equal(JSON.stringify(issuerLines(issuerViewOf({ ...s, status: 'verified' }, 'vi'), t)).includes('Tên tự khai'), false);
  });

  it('shows the name given at receipt, with the identifier; X.509 never has one', () => {
    const offer = { issuerUri: ISS, issuerDid: DID, issuerDisplay: [], configuration: { vct: VCT.diploma }, txCode: null, codeRedeemed: false };
    const accepting = receiveReducer(receiveReducer(receiveReducer(initialReceiveState, { type: 'device-checked', ready: true }), { type: 'resolved', result: { ok: true, offer } }), { type: 'submit' });
    const received = receiveReducer(accepting, { type: 'accepted', result: { ok: true, credentialId: 'c', vct: VCT.diploma, issuerName: null, issuerDid: DID, issuerDisplayName: NAME, status: 'valid' } });
    assert.equal(received.issuerDisplayName, NAME);
    const lines = issuerLines(issuerViewOf({ ...received, status: 'verified' }, 'vi'), t);
    assert.deepEqual([lines[0].text, lines[2].text], [NAME, `Mã định danh nơi cấp ${ID}`]);
    // Not checked yet (status unknown) still shows it; a receipt without a name shows none.
    assert.equal(issuerViewOf({ ...received, status: 'unknown' }, 'vi').issuerDisplayName, NAME);
    assert.equal(receiveReducer(accepting, { type: 'accepted', result: { ok: true, credentialId: 'c', vct: VCT.diploma, issuerName: null, issuerDid: DID, issuerDisplayName: null, status: 'valid' } }).issuerDisplayName, null);
    assert.equal(receiveReducer(accepting, { type: 'accepted', result: { ok: true, credentialId: 'c', vct: VCT.diploma, issuerName: null, issuerDid: DID, status: 'valid' } }).issuerDisplayName, null);
    // The X.509 path: the trust list's name, whatever else the result carries.
    const x509 = { issuerUri: ISS, issuerDid: null, issuerDisplay: [], configuration: { vct: VCT.diploma }, txCode: null, codeRedeemed: false };
    const xs = receiveReducer(receiveReducer(receiveReducer(initialReceiveState, { type: 'device-checked', ready: true }), { type: 'resolved', result: { ok: true, offer: x509 } }), { type: 'submit' });
    const xr = receiveReducer(xs, { type: 'accepted', result: { ok: true, credentialId: 'c', vct: VCT.diploma, issuerName: 'Trường Mẫu', issuerDisplayName: NAME, status: 'valid' } });
    assert.deepEqual([xr.issuerName, xr.issuerDisplayName], ['Trường Mẫu', undefined]);
    const xv = credentialDetailView(details({ trustPath: 'x509', issuerDid: null, issuerName: 'Trường Mẫu', issuerDisplayName: NAME }), 'vi');
    assert.deepEqual(issuerLines(xv, t), [{ kind: 'issuer', text: 'Trường Mẫu' }]);
  });

  it('a re-check replaces the name with its own answer: no name from an earlier check, none for a failed result', () => {
    const loaded = detailReducer(initialDetailState, { type: 'loaded', result: { ok: true, credential: details({ issuerDisplayName: NAME }) } });
    const refresh = (state, result) => detailReducer(detailReducer(state, { type: 'refresh' }), { type: 'refreshed', result, checkedAt: '2026-11-26T00:00:00Z' });
    const shown = (state) => credentialDetailView(state.details, 'vi').issuerDisplayName;
    assert.equal(shown(loaded), NAME);
    // CertNet unreachable now: the answer carries no name, and the earlier one is not kept.
    assert.equal(shown(refresh(loaded, { ok: true, status: 'valid', issuerDisplayName: null })), null);
    assert.equal(shown(refresh(loaded, { ok: true, status: 'valid' })), null);
    // Another name now: the new one.
    assert.equal(shown(refresh(loaded, { ok: true, status: 'valid', issuerDisplayName: 'Tên mới' })), 'Tên mới');
    // The re-check says the document is not valid, whatever name the SDK still answers with.
    assert.equal(shown(refresh(loaded, { ok: true, status: 'invalid', issuerDisplayName: NAME })), null);
    assert.equal(shown(refresh(loaded, { ok: true, status: 'revoked', issuerDisplayName: NAME })), null);
    // A re-check that itself failed says nothing new: what the screen has stays.
    assert.equal(shown(refresh(loaded, { ok: false, code: 'NETWORK_ERROR' })), NAME);
    // The X.509 path takes none from a re-check.
    const x509 = detailReducer(initialDetailState, { type: 'loaded', result: { ok: true, credential: details({ trustPath: 'x509', issuerDid: null, issuerName: 'Trường Mẫu' }) } });
    assert.equal(refresh(x509, { ok: true, status: 'valid', issuerDisplayName: NAME }).details.issuerDisplayName, undefined);
  });

  it('does not remember a name: the wallet\'s issuer-name store gets nothing from a DID-path name', async () => {
    const writes = [];
    const storage = { getItem: async () => null, setItem: async (k, v) => void writes.push([k, v]) };
    const sdk = {
      offers: { accept: async () => ({ ok: true, credentialId: 'c', vct: VCT.diploma, issuerName: null, issuerDid: DID, issuerDisplayName: NAME, status: 'valid' }) },
      credentials: { list: async () => [row()], get: async () => ({ ok: true, credential: details({ issuerDisplayName: NAME }) }) },
    };
    const wallet = withIssuerNames(storage, sdk);
    const accepted = await wallet.accept({ issuerUri: ISS, issuerDid: DID }, {});
    const opened = await wallet.get('d');
    assert.equal(accepted.issuerDisplayName, NAME, 'handed through for this screen only');
    assert.equal(opened.credential.issuerDisplayName, NAME);
    assert.deepEqual(writes, []);
    assert.equal('issuerDisplayName' in (await wallet.list())[0], false, 'a later list carries none');
  });
});

describe('a verifier recognised through CertNet on the share consent', () => {
  const VDID = 'did:certnet:testnet:7c1d9e02aa';
  it('shows the CertNet name (the title), the note on who wrote it and the complete DID', () => {
    const lines = verifierLines({ trusted: true, ten: 'Nhà tuyển dụng A', did: VDID }, t);
    assert.deepEqual(lines, [{ kind: 'note', text: t('wallet.trustPath.nameFromCertNet') }, { kind: 'issuer', text: `Mã định danh bên kiểm tra ${VDID}` }]);
    assert.equal(translate('en', 'wallet.trustPath.verifierId', { id: VDID }), `Verifier ID ${VDID}`);
  });
  it('with no registry name (ten is the DID) only the DID line; X.509 and untrusted verifiers add nothing', () => {
    assert.deepEqual(verifierLines({ trusted: true, ten: VDID, did: VDID }, t).map((l) => l.kind), ['issuer']);
    assert.deepEqual(verifierLines({ trusted: true, ten: 'Nhà Tuyển Dụng', maToChuc: 'VATVN-1' }, t), []);
    assert.deepEqual(verifierLines({ trusted: false }, t), []);
  });
});

describe('the wording: the new lines and "issuer not recognised" on the DID path', () => {
  it('names where the name comes from, in Vietnamese with diacritics and in English', () => {
    assert.equal(t('wallet.trustPath.nameFromCertNet'), 'Tên do bên công nhận ghi trên CertNet');
    assert.match(translate('en', 'wallet.trustPath.nameFromCertNet'), /CertNet/);
    assert.match(t('wallet.trustPath.nameNotUnique'), /trùng.*luôn hiện kèm mã định danh của nơi cấp/);
    // With no name the line that says why there is none is true whatever the cause (CertNet silent, no name recorded).
    assert.equal(/chưa ghi tên/.test(t('wallet.trustPath.didNoName')), false);
    for (const key of ['wallet.detail.waitingCertNet', 'wallet.present.checkingSlow']) {
      for (const locale of ['vi', 'en']) assert.notEqual(translate(locale, key), key, `${locale} ${key}`);
    }
  });

  it('an issuer CertNet does not recognise for this kind of document reads as that, not as a network problem', () => {
    const sentence = t('wallet.didPath.ISSUER_NOT_TRUSTED');
    assert.match(sentence, /không được công nhận/);
    assert.match(sentence, /loại giấy tờ này/);
    assert.equal(/mạng|kết nối|chưa trả lời|thử lại|chưa kiểm tra được/i.test(sentence), false, sentence);
    const checks = [
      { id: 'did_resolution', ok: true, code: null },
      { id: 'issuer_trust', ok: false, code: 'ISSUER_NOT_TRUSTED' },
    ];
    assert.equal(failureView('CREDENTIAL_INVALID', checks).detailKey, 'wallet.didPath.ISSUER_NOT_TRUSTED');
    assert.notEqual(failureView('CREDENTIAL_INVALID', checks).detailKey, 'wallet.didPath.TRUST_LIST_UNAVAILABLE');
  });
});

describe('the screens show the issuer through the one rule', () => {
  const dir = path.join(__dirname, '../src/native/screens/identity');
  const files = fs.readdirSync(dir, { recursive: true }).filter((f) => f.endsWith('.tsx'));
  const source = (f) => fs.readFileSync(path.join(dir, f), 'utf8');

  it('the received screen, the detail and the share consent draw the issuer from issuerLines', () => {
    for (const f of ['receive/ReceiveCredentialScreen.tsx', 'credential-detail/CredentialDetailScreen.tsx', 'present/PresentCredentialScreen.tsx']) {
      assert.match(source(f), /\bissuerLines\(/, f);
      assert.match(source(f), /<IssuerLines\b/, f);
    }
  });

  it('no screen reads a CertNet name or the issuer\'s own metadata by another way', () => {
    for (const f of files) {
      // Only the "is there a name" test that picks which sentence follows it.
      for (const use of source(f).match(/.{0,30}\.issuerDisplayName.{0,12}/g) ?? []) assert.match(use, /\.issuerDisplayName === null/, `${f}: ${use}`);
    }
  });
});
