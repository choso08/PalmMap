import { restoreWebFiles } from './web/fileSystem';
import { installSideScroll } from './web/sideScroll';
import { installUiScale } from './web/uiScale';

/** In a browser: the files kept from earlier visits, back in memory first. */
export async function boot(): Promise<void> {
  installUiScale();
  installSideScroll();
  await restoreWebFiles();
}
