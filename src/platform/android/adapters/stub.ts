/** 空操作退订函数 */
const noop = (): void => {};

/** 语义上返回集合的方法，缺能力时回退为空数组，避免调用方直接 `.map` */
const LIST_METHOD = /^(list|list[A-Z]|get[A-Z]\w*List)$/;

/**
 * 生成尚未实现分组的占位对象
 *
 * 以 `on` 开头的方法返回可调用的退订函数，集合型方法返回空数组，
 * 其余方法返回失败响应，保证界面在能力缺失时既不抛错也不误判为成功
 * @param label - 分组名称，用于开发期告警
 * @param overrides - 需要真实可读的属性，例如 `system.platform`
 * @returns 与目标接口同形状的占位对象
 */
export const stubApi = <T extends object>(label: string, overrides: Partial<T> = {}): T =>
  new Proxy({ ...overrides } as Record<string | symbol, unknown>, {
    get(target, prop) {
      if (typeof prop === "symbol") return Reflect.get(target, prop);
      if (prop in target) return target[prop];
      if (prop.startsWith("on")) return () => noop;
      if (LIST_METHOD.test(prop)) {
        console.warn(`[android] ${label}.${prop} 尚未实现`);
        return () => Promise.resolve([]);
      }
      return () => {
        console.warn(`[android] ${label}.${prop} 尚未实现`);
        return Promise.resolve({ success: false, error: "unsupported" });
      };
    },
  }) as T;
