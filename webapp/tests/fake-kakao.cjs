// 테스트 서버에 먼저 불러와, 카카오 로그인과 장소 검색 요청을 가짜 서버로 돌린다. 그 밖의 바깥 요청은 막는다.
const http = require("node:http");
const https = require("node:https");

https.request = (url, options, callback) => {
  const { hostname, pathname } = new URL(url);
  if (hostname !== "kauth.kakao.com" && hostname !== "kapi.kakao.com") {
    throw new Error(`테스트에서 막은 요청: ${hostname}`);
  }
  return http.request(process.env.FAKE_KAKAO_URL + pathname, { ...options, agent: undefined }, callback);
};

const realFetch = globalThis.fetch;
globalThis.fetch = async (url, options) => {
  const { hostname, pathname, search } = new URL(url);
  if (hostname !== "dapi.kakao.com") throw new Error(`테스트에서 막은 요청: ${hostname}`);
  return realFetch(process.env.FAKE_KAKAO_URL + pathname + search, options);
};
