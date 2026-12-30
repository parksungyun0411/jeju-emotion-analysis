// 앱이 정한 시간 제한을 테스트에서 기다리지 않도록, 30초에서 2분 사이의 대기를 0.3초로 줄인다.
// 제한을 정하지 않으면 SDK 기본값인 10분이 쓰이고, 그것은 줄이지 않으므로 테스트가 실패한다.
const realSetTimeout = globalThis.setTimeout;
globalThis.setTimeout = Object.assign(
  (fn, ms, ...args) => realSetTimeout(fn, ms >= 30_000 && ms <= 120_000 ? 300 : ms, ...args),
  realSetTimeout
);
