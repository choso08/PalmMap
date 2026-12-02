import { restoreWebFiles } from './web/fileSystem';

/** In a browser: the files kept from earlier visits, back in memory first. */
export async function boot(): Promise<void> {
  await restoreWebFiles();
}
