// Pure (no react-native) so a node test can check the contrast numbers.
/** UX-016: status label TEXT on its tint in the light theme (the dot/icon/tint keep the brighter tone). */
export const lightStatusText = { success: '#0B7A4B', warning: '#A94C07', danger: '#C4161F' } as const;
/** UX-016: dark-theme fill of the primary button (white text 5.19:1). `primaryDark` stays the link-text colour. */
export const darkPrimaryButton = '#4F5FE0';
/** Tint of the status pill: tone + this alpha (hex) over the card. */
export const STATUS_TINT_ALPHA = '26';
/** UX-016: dark-theme danger label text; the bright red-400 is only 4.36:1 on its tint. */
export const darkDangerText = '#FC8294';
