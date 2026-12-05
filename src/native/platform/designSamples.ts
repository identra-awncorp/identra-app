// The design-sample screens (sample profile, governance toggles) stay reachable for developers only:
// a dev build without the scripted review wallet. Release builds and the review web export (the
// harness build, which is made with --dev) both hide them.
import { harness } from 'identra-wallet-harness';

export const SHOW_DESIGN_SAMPLES = __DEV__ && !harness;
