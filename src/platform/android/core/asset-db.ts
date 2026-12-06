/** 主题资源库名 */
const DB_NAME = "splayer-android";
/** 主题资源对象仓库 */
const STORE_NAME = "theme-assets";
/** 版本号，结构变更时递增 */
const DB_VERSION = 1;

/**
 * 打开资源数据库
 * @returns 已就绪的数据库连接
 */
const openDb = (): Promise<IDBDatabase> =>
  new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) db.createObjectStore(STORE_NAME);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("打开 IndexedDB 失败"));
  });

/**
 * 在一个事务中执行操作
 * @param mode - 事务模式
 * @param run - 具体的仓库操作
 */
const withStore = async (
  mode: IDBTransactionMode,
  run: (store: IDBObjectStore) => void,
): Promise<void> => {
  const db = await openDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const transaction = db.transaction(STORE_NAME, mode);
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error ?? new Error("IndexedDB 事务失败"));
      run(transaction.objectStore(STORE_NAME));
    });
  } finally {
    db.close();
  }
};

/**
 * 保存二进制资源
 * @param key - 资源键
 * @param blob - 资源内容
 */
export const putAsset = (key: string, blob: Blob): Promise<void> =>
  withStore("readwrite", (store) => {
    store.put(blob, key);
  });

/**
 * 清空全部主题资源
 */
export const clearAssets = (): Promise<void> =>
  withStore("readwrite", (store) => {
    store.clear();
  });
