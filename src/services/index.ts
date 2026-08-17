/**
 * Data-source selection.
 *
 * To go live against SharePoint, replace the body of `getDataSource` with a
 * `GraphDataSource` instance. Nothing else in the application changes.
 */

import type { ValetDataSource } from './dataSource';
import { ProcessedDataSource } from './processedDataSource';

let instance: ValetDataSource | null = null;

export function getDataSource(): ValetDataSource {
  if (!instance) {
    instance = new ProcessedDataSource();

    // --- Live configuration (uncomment once the app registration exists) ---
    // instance = new GraphDataSource({
    //   siteId: import.meta.env.VITE_SHAREPOINT_SITE_ID,
    //   itemId: import.meta.env.VITE_WORKBOOK_ITEM_ID,
    //   getAccessToken: () => msal.acquireTokenSilent(request).then(r => r.accessToken),
    // });
  }
  return instance;
}

/** Test seam: lets a spec inject a fake source. */
export function setDataSource(source: ValetDataSource | null): void {
  instance = source;
}

export * from './dataSource';
