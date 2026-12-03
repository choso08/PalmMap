import { restoreWebFiles } from './web/fileSystem';
import { installSideScroll } from './web/sideScroll';

/** In a browser: the files kept from earlier visits, back in memory first. */
export async function boot(): Promise<void> {
  installSideScroll();
  await restoreWebFiles();
}
