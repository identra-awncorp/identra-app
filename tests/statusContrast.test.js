const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { describe, it } = require('node:test');

const { darkDangerText, darkPrimaryButton, lightStatusText, STATUS_TINT_ALPHA } = require('../.tmp-test/src/native/statusColors');

// UX-016: WCAG 2.x contrast of the status label (text on its translucent tint over the card) and of the main button.
const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const lum = (hex) => {
  const [r, g, b] = rgb(hex).map((v) => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const ratio = (a, b) => {
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};
const over = (tone, card) => {
  const a = parseInt(STATUS_TINT_ALPHA, 16) / 255;
  const [t, c] = [rgb(tone), rgb(card)];
  return `#${t.map((v, i) => Math.round(v * a + c[i] * (1 - a)).toString(16).padStart(2, '0')).join('')}`;
};

const themeSource = fs.readFileSync(path.join(__dirname, '../src/native/theme.ts'), 'utf8');
const palette = (group, shade) => themeSource.match(new RegExp(`${group}: \\{[^}]*?\\b${shade}: '(#[0-9A-Fa-f]{6})'`))[1];
const CARD = { light: '#FFFFFF', dark: palette('gray', 800) };
const tones = {
  light: { success: palette('green', 600), warning: palette('orange', 500), danger: palette('red', 500) },
  dark: { success: palette('green', 500), warning: palette('orange', 400), danger: palette('red', 400) },
};
const textColor = { light: lightStatusText, dark: { ...tones.dark, danger: darkDangerText } };

describe('UX-016 contrast', () => {
  for (const mode of ['light', 'dark']) {
    for (const kind of ['success', 'warning', 'danger']) {
      it(`${mode} status text (${kind}) is >= 4.5:1 on its tint`, () => {
        const r = ratio(textColor[mode][kind], over(tones[mode][kind], CARD[mode]));
        assert.ok(r >= 4.5, `${mode}/${kind} ${r.toFixed(2)}:1`);
      });
    }
  }

  it('the dark primary button fill takes white text at >= 4.5:1', () => {
    assert.ok(ratio('#FFFFFF', darkPrimaryButton) >= 4.5);
  });

  it('the light primary button fill (primaryDark) takes white text at >= 4.5:1', () => {
    assert.ok(ratio('#FFFFFF', palette('blue', 700)) >= 4.5);
  });

  it('theme.ts wires the tokens: dark primaryDark is not the button fill, and the pill reads the text tokens', () => {
    assert.match(themeSource, /primaryButton: darkPrimaryButton/);
    assert.match(themeSource, /dangerText: lightStatusText\.danger/);
    const pill = fs.readFileSync(path.join(__dirname, '../src/native/components/AppUiPrimitives.tsx'), 'utf8');
    assert.match(pill, /backgroundColor: colors\.primaryButton/);
    assert.match(pill, /colors\.successText/);
  });
});
