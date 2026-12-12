import { describe, expect, it } from "vitest";
import { normalizeNeteaseComment, normalizeNeteaseCommentPage } from "./normalize";

describe("网易云评论归一化", () => {
  it("映射用户、时间、位置与点赞数", () => {
    expect(
      normalizeNeteaseComment({
        commentId: 42,
        content: "  好听  ",
        time: 1700000000000,
        likedCount: 7,
        ipLocation: { location: "浙江" },
        user: { userId: 9, nickname: "听歌的人", avatarUrl: "https://a.png" },
      }),
    ).toEqual({
      id: "42",
      userId: "9",
      userName: "听歌的人",
      avatar: "https://a.png",
      text: "好听",
      time: 1700000000000,
      location: "浙江",
      likedCount: 7,
    });
  });

  it("缺 id 或正文的评论被丢弃", () => {
    expect(normalizeNeteaseComment({ content: "无 id" })).toBeNull();
    expect(normalizeNeteaseComment({ commentId: 1, content: "   " })).toBeNull();
  });

  it("被回复的评论递归进 reply", () => {
    const item = normalizeNeteaseComment({
      commentId: 1,
      content: "回复你",
      beReplied: [{ commentId: 2, content: "被回复", replyCount: 3 }],
    });
    expect(item?.reply).toHaveLength(1);
    expect(item?.reply?.[0]).toMatchObject({ id: "2", text: "被回复", replyTotal: 3 });
  });

  it("热门评论读 hotComments，总数取接口给出的 total", () => {
    const page = normalizeNeteaseCommentPage(
      { total: 88, hotComments: [{ commentId: 1, content: "热门" }] },
      "hot",
      1,
      20,
    );
    expect(page.list.map((item) => item.text)).toEqual(["热门"]);
    expect(page).toMatchObject({ total: 88, page: 1, limit: 20 });
  });

  it("最新评论读 comments，总数回落到列表长度", () => {
    const page = normalizeNeteaseCommentPage(
      { comments: [{ commentId: 1, content: "最新" }, { content: "缺 id" }] },
      "new",
      2,
      20,
    );
    expect(page.list).toHaveLength(1);
    expect(page.total).toBe(1);
  });

  it("结果被 data 包裹时仍能取出列表与总数", () => {
    const page = normalizeNeteaseCommentPage(
      { data: { totalCount: 12, comments: [{ commentId: 3, content: "包裹" }] } },
      "new",
      1,
      20,
    );
    expect(page.list).toHaveLength(1);
    expect(page.total).toBe(12);
  });

  it("空响应返回空列表而不是报错", () => {
    expect(normalizeNeteaseCommentPage({}, "hot", 1, 20)).toEqual({
      list: [],
      total: 0,
      page: 1,
      limit: 20,
    });
  });
});
