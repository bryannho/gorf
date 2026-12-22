import { registerRootComponent } from 'expo';

// Defines the background location task. It must exist before the app registers,
// because iOS can relaunch the app in the background just to deliver a fix.
import './src/location/watcher';
import App from './App';

// registerRootComponent calls AppRegistry.registerComponent('main', () => App);
// It also ensures that whether you load the app in Expo Go or in a native build,
// the environment is set up appropriately
registerRootComponent(App);
