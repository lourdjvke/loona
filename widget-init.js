// Native widget bootstrap for Loona (runs only inside Mach APK)
(function () {
  if (!window.Mach || !window.Mach.isNative) return;

  async function setupWidgets() {
    try {
      // Slot 3: Live movie feed from the app's own API
      await window.Mach.widget.updateSlot('3', {
        mode: 'grid',
        edgeStyle: 'smooth',
        gridCount: 4,
        title: 'Trending',
        subtitle: 'Live from Loona',
        buttonText: 'Browse',
        buttonPosition: 'bottom',
        buttonRoute: 'browse.html',
        apiSync: {
          url: 'https://movies-worker.codalchemy.workers.dev/api/feed/latest?source=all',
          itemsPath: 'results',
          itemImagePath: 'poster',
          itemTitlePath: 'title',
          itemRouteTemplate: 'browse.html#detail?id={{id}}',
          metricLabel: 'LIVE'
        }
      });
      await window.Mach.widget.syncSlot('3');

      // Slot 2: Device photos if permission granted
      const media = await window.Mach.media.requestPermission('images');
      if (media && media.granted) {
        const pics = await window.Mach.media.listImages({ limit: 4, includeThumbnails: false });
        if (pics && pics.items && pics.items.length) {
          await window.Mach.widget.updateSlot('2', {
            mode: 'grid',
            edgeStyle: 'smooth',
            gridCount: Math.min(4, pics.items.length),
            title: 'My Photos',
            subtitle: 'From device',
            images: pics.items.slice(0, 4).map(function (p) { return p.uri; }),
            routes: pics.items.slice(0, 4).map(function () { return 'browse.html'; }),
            synced: true
          });
        }
      }
    } catch (e) {
      console.log('Widget setup skipped', e);
    }
  }

  if (document.readyState === 'complete') setupWidgets();
  else window.addEventListener('load', setupWidgets);
})();
