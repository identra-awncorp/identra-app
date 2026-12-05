import { HardDrive, Trash2 } from 'lucide-react-native';
import { Alert, Text } from 'react-native';
import { AppHeader, Card, ScreenScroll } from '../../../components/AppUiPrimitives';
import { useI18n } from '../../../i18n';
import type { AppColors } from '../../../theme';
import { SettingsLink } from '../components/SettingsLink';
import { settingsStyles as styles } from '../settingsStyles';

export function DataSettingsScreen({
  colors,
  onBack,
  onClearDemo,
  onResetDemo,
}: {
  colors: AppColors;
  onBack: () => void;
  onClearDemo: () => void;
  onResetDemo: () => void;
}) {
  const { t } = useI18n();
  const confirmClear = () =>
    Alert.alert(t('settings.data.clearTitle'), t('settings.data.clearDescription'), [
      { text: t('common.cancel'), style: 'cancel' },
      { text: t('settings.data.clearAction'), style: 'destructive', onPress: onClearDemo },
    ]);
  const confirmReset = () =>
    Alert.alert(t('settings.data.restoreConfirmTitle'), t('settings.data.restoreConfirmDescription'), [
      { text: t('common.cancel'), style: 'cancel' },
      { text: t('settings.data.restoreConfirmAction'), style: 'destructive', onPress: onResetDemo },
    ]);

  return (
    <ScreenScroll id="screen-settings-data" colors={colors}>
      <AppHeader colors={colors} title={t('settings.data.title')} onBack={onBack} />
      <Text style={[styles.sampleSettingsDescription, { color: colors.textSecondary }]}>{t('settings.data.description')}</Text>
      <Card colors={colors} style={styles.settingsList}>
        <SettingsLink colors={colors} icon={Trash2} title={t('settings.data.emptyDemoTitle')} description={t('settings.data.emptyDemoDescription')} onPress={confirmClear} danger />
        <SettingsLink colors={colors} icon={HardDrive} title={t('settings.data.restoreDemoTitle')} description={t('settings.data.restoreDemoDescription')} onPress={confirmReset} divider />
      </Card>
    </ScreenScroll>
  );
}
