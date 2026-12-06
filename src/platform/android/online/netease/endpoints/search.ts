/**
 * 搜索相关接口
 */

import type { NeteaseModule } from "../types";
import { numberParam, stringParam } from "../types";

/**
 * 搜索（cloudsearch 端点，返回结构更细）
 * @param query - keywords / type / limit / offset
 * @param request - 请求函数
 * @returns 搜索结果
 */
const cloudsearch: NeteaseModule = (query, request) =>
  request("/api/cloudsearch/pc", {
    s: stringParam(query.keywords),
    type: numberParam(query.type, 1),
    limit: numberParam(query.limit, 30),
    offset: numberParam(query.offset, 0),
    total: true,
  });

/**
 * 搜索（旧端点，type 2000 走语音搜索）
 * @param query - keywords / type / limit / offset
 * @param request - 请求函数
 * @returns 搜索结果
 */
const search: NeteaseModule = (query, request) => {
  if (stringParam(query.type) === "2000") {
    return request("/api/search/voice/get", {
      keyword: stringParam(query.keywords),
      scene: "normal",
      limit: numberParam(query.limit, 30),
      offset: numberParam(query.offset, 0),
    });
  }
  return request("/api/search/get", {
    s: stringParam(query.keywords),
    type: numberParam(query.type, 1),
    limit: numberParam(query.limit, 30),
    offset: numberParam(query.offset, 0),
  });
};

/**
 * 搜索建议
 * @param query - keywords / type(mobile 时走 keyword 端点)
 * @param request - 请求函数
 * @returns 建议列表
 */
const searchSuggest: NeteaseModule = (query, request) => {
  const type = query.type === "mobile" ? "keyword" : "web";
  return request(
    `/api/search/suggest/${type}`,
    { s: stringParam(query.keywords) },
    { crypto: "weapi" },
  );
};

/** 搜索相关接口表 */
export const searchModules: Record<string, NeteaseModule> = {
  cloudsearch,
  search,
  search_suggest: searchSuggest,
};
