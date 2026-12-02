import { registerRootComponent } from 'expo';

import App from './App';
import { boot } from './src/boot';

// registerRootComponent calls AppRegistry.registerComponent('main', () => App).
// In a browser, the files kept from earlier visits are read back first.
void boot()
  .catch(() => undefined)
  .then(() => registerRootComponent(App));
