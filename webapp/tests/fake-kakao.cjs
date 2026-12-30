// 테스트 서버에 먼저 불러와, 카카오 로그인 서버로 가는 요청에 가짜로 답한다. 그 밖의 https 요청은 막는다.
const http = require("node:http");
const https = require("node:https");

https.request = (url, options, callback) => {
  const { hostname, pathname } = new URL(url);
  if (hostname !== "kauth.kakao.com" && hostname !== "kapi.kakao.com") {
    throw new Error(`테스트에서 막은 요청: ${hostname}`);
  }
  return http.request(process.env.FAKE_KAKAO_URL + pathname, { ...options, agent: undefined }, callback);
};
