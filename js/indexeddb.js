/**
 * Loona Streaming — IndexedDB Offline Media & Blob Engine
 * Stores full video Blobs, metadata, and poster assets for 100% offline playback.
 * Works seamlessly alongside OPFS to ensure offline persistence across all browsers.
 */
(function (root) {
  'use strict';

  var StreamFlix = (root.StreamFlix = root.StreamFlix || {});
  var DB_NAME = 'LoonaDB_v1';
  var DB_VERSION = 1;
  var STORE_VIDEOS = 'videoBlobs';
  var STORE_SHOWS = 'shows';

  var dbInstance = null;
  var dbPromise = null;

  function openDB() {
    if (dbInstance) return Promise.resolve(dbInstance);
    if (dbPromise) return dbPromise;

    if (!root.indexedDB) {
      return Promise.resolve(null);
    }

    dbPromise = new Promise(function (resolve, reject) {
      try {
        var req = root.indexedDB.open(DB_NAME, DB_VERSION);

        req.onupgradeneeded = function (e) {
          var db = e.target.result;
          if (!db.objectStoreNames.contains(STORE_VIDEOS)) {
            db.createObjectStore(STORE_VIDEOS, { keyPath: 'key' });
          }
          if (!db.objectStoreNames.contains(STORE_SHOWS)) {
            db.createObjectStore(STORE_SHOWS, { keyPath: 'showId' });
          }
        };

        req.onsuccess = function (e) {
          dbInstance = e.target.result;
          resolve(dbInstance);
        };

        req.onerror = function () {
          resolve(null);
        };
      } catch (_) {
        resolve(null);
      }
    });

    return dbPromise;
  }

  async function putVideoBlob(showId, epKey, blob, meta) {
    var db = await openDB();
    if (!db) return false;
    var taskKey = showId + '::' + epKey;

    return new Promise(function (resolve) {
      try {
        var tx = db.transaction([STORE_VIDEOS], 'readwrite');
        var store = tx.objectStore(STORE_VIDEOS);
        var entry = {
          key: taskKey,
          showId: showId,
          epKey: epKey,
          blob: blob,
          mimeType: (blob && blob.type) || 'video/mp4',
          size: (blob && blob.size) || 0,
          meta: meta || {},
          updatedAt: Date.now()
        };
        store.put(entry);
        tx.oncomplete = function () {
          resolve(true);
        };
        tx.onerror = function () {
          resolve(false);
        };
      } catch (_) {
        resolve(false);
      }
    });
  }

  async function getVideoBlob(showId, epKey) {
    var db = await openDB();
    if (!db) return null;
    var taskKey = showId + '::' + epKey;

    return new Promise(function (resolve) {
      try {
        var tx = db.transaction([STORE_VIDEOS], 'readonly');
        var store = tx.objectStore(STORE_VIDEOS);
        var req = store.get(taskKey);
        req.onsuccess = function () {
          var res = req.result;
          if (res && res.blob) {
            resolve(res.blob);
          } else {
            resolve(null);
          }
        };
        req.onerror = function () {
          resolve(null);
        };
      } catch (_) {
        resolve(null);
      }
    });
  }

  async function deleteVideoBlob(showId, epKey) {
    var db = await openDB();
    if (!db) return false;
    var taskKey = showId + '::' + epKey;

    return new Promise(function (resolve) {
      try {
        var tx = db.transaction([STORE_VIDEOS], 'readwrite');
        var store = tx.objectStore(STORE_VIDEOS);
        store.delete(taskKey);
        tx.oncomplete = function () {
          resolve(true);
        };
        tx.onerror = function () {
          resolve(false);
        };
      } catch (_) {
        resolve(false);
      }
    });
  }

  async function putShow(showRecord) {
    if (!showRecord || !showRecord.showId) return false;
    var db = await openDB();
    if (!db) return false;

    return new Promise(function (resolve) {
      try {
        var tx = db.transaction([STORE_SHOWS], 'readwrite');
        var store = tx.objectStore(STORE_SHOWS);
        store.put(showRecord);
        tx.oncomplete = function () {
          resolve(true);
        };
        tx.onerror = function () {
          resolve(false);
        };
      } catch (_) {
        resolve(false);
      }
    });
  }

  async function getShow(showId) {
    var db = await openDB();
    if (!db) return null;

    return new Promise(function (resolve) {
      try {
        var tx = db.transaction([STORE_SHOWS], 'readonly');
        var store = tx.objectStore(STORE_SHOWS);
        var req = store.get(showId);
        req.onsuccess = function () {
          resolve(req.result || null);
        };
        req.onerror = function () {
          resolve(null);
        };
      } catch (_) {
        resolve(null);
      }
    });
  }

  async function getAllShows() {
    var db = await openDB();
    if (!db) return [];

    return new Promise(function (resolve) {
      try {
        var tx = db.transaction([STORE_SHOWS], 'readonly');
        var store = tx.objectStore(STORE_SHOWS);
        var req = store.getAll();
        req.onsuccess = function () {
          resolve(req.result || []);
        };
        req.onerror = function () {
          resolve([]);
        };
      } catch (_) {
        resolve([]);
      }
    });
  }

  async function deleteShow(showId) {
    var db = await openDB();
    if (!db) return false;

    return new Promise(function (resolve) {
      try {
        var tx = db.transaction([STORE_SHOWS, STORE_VIDEOS], 'readwrite');
        var showStore = tx.objectStore(STORE_SHOWS);
        showStore.delete(showId);

        var videoStore = tx.objectStore(STORE_VIDEOS);
        var req = videoStore.openCursor();
        req.onsuccess = function (e) {
          var cursor = e.target.result;
          if (cursor) {
            if (cursor.value && cursor.value.showId === showId) {
              cursor.delete();
            }
            cursor.continue();
          }
        };

        tx.oncomplete = function () {
          resolve(true);
        };
        tx.onerror = function () {
          resolve(false);
        };
      } catch (_) {
        resolve(false);
      }
    });
  }

  StreamFlix.IndexedDB = {
    openDB: openDB,
    putVideoBlob: putVideoBlob,
    getVideoBlob: getVideoBlob,
    deleteVideoBlob: deleteVideoBlob,
    putShow: putShow,
    getShow: getShow,
    getAllShows: getAllShows,
    deleteShow: deleteShow
  };
})(window);
