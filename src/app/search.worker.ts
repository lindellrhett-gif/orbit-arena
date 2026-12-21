// The background worker for seed searches: see searchJobs.ts.

import { runSearch, type SearchRequest } from './searchJobs';

self.onmessage = (ev: MessageEvent<SearchRequest>) => {
  self.postMessage(runSearch(ev.data));
};
