/**
 * Pure Vanilla JavaScript — Onboarding & Profile Selection Controller
 * Delegates storage & URL parameter recovery to StreamFlix.Storage and StreamFlix.UrlState.
 */
(function () {
  'use strict';

  var Storage = window.StreamFlix.Storage;
  var UrlState = window.StreamFlix.UrlState;
  var Loader = window.StreamFlix.Loader;

  /* ========================================================================
     PAGE 1: ONBOARDING (index.html)
     ======================================================================== */
  function initOnboardingPage() {
    UrlState.syncThemeColorMeta('#060606');

    var slides = [
      {
        title: 'Unlimited offer<br />of movies, series<br />&amp; programs',
        subtitle:
          'Watch anytime, anywhere. Cancel your<br />subscription at any time at no extra cost',
        transform: 'rotate(-15deg) translate3d(0, 0, 0)',
      },
      {
        title: 'Download and<br />watch offline<br />on the go',
        subtitle:
          'Save your favorite shows and films<br />to enjoy without an internet connection',
        transform: 'rotate(-14deg) translate3d(-2cqw, -2cqw, 0)',
      },
      {
        title: 'No contracts,<br />no hidden fees,<br />total freedom',
        subtitle:
          'Switch plans or pause your membership<br />in seconds whenever your schedule changes',
        transform: 'rotate(-16deg) translate3d(2cqw, -1.5cqw, 0)',
      },
      {
        title: 'Personalized<br />profiles for<br />everyone',
        subtitle:
          'Dedicated watchlists and tailored picks<br />for up to five family members and kids',
        transform: 'rotate(-15deg) translate3d(0, -3cqw, 0)',
      },
    ];

    var titleEl = document.getElementById('onboardingTitle');
    var subtitleEl = document.getElementById('onboardingSubtitle');
    var copyEl = document.getElementById('onboardingCopy');
    var gridEl = document.getElementById('collageGrid');
    var dots = Array.from(document.querySelectorAll('.carousel-dot'));
    var gestureArea = document.getElementById('onboardingGestureArea');

    if (!titleEl || !subtitleEl || !copyEl || dots.length === 0) return;

    var initialSlideParam = Number(UrlState.getSearchParams().get('slide') || '0');
    var currentSlide =
      isFinite(initialSlideParam) && initialSlideParam >= 0 && initialSlideParam < slides.length
        ? initialSlideParam
        : 0;

    function applySlide(index, animate) {
      var nextIndex = (index + slides.length) % slides.length;
      currentSlide = nextIndex;

      dots.forEach(function (dot, idx) {
        var active = idx === currentSlide;
        dot.classList.toggle('is-active', active);
        dot.setAttribute('aria-selected', String(active));
      });

      UrlState.updateSingleParam('slide', currentSlide === 0 ? null : currentSlide, false);

      if (!animate) {
        if (gridEl) gridEl.style.transform = slides[currentSlide].transform;
        titleEl.innerHTML = slides[currentSlide].title;
        subtitleEl.innerHTML = slides[currentSlide].subtitle;
        return;
      }

      copyEl.classList.add('is-switching');
      if (gridEl) {
        gridEl.style.transform = slides[currentSlide].transform;
      }

      window.setTimeout(function () {
        titleEl.innerHTML = slides[currentSlide].title;
        subtitleEl.innerHTML = slides[currentSlide].subtitle;
        copyEl.classList.remove('is-switching');
      }, 150);
    }

    function goToSlide(index) {
      var nextIndex = (index + slides.length) % slides.length;
      if (nextIndex === currentSlide) return;
      applySlide(nextIndex, true);
    }

    if (currentSlide !== 0) {
      applySlide(currentSlide, false);
    }

    var onboardingShell = document.querySelector('.phone-shell');
    if (Loader && onboardingShell && UrlState.getSearchParams().get('slide')) {
      Loader.settle(onboardingShell, Promise.resolve(), 'onboardingSettleLoader', 160);
    }

    dots.forEach(function (dot) {
      dot.addEventListener('click', function () {
        var idx = Number(dot.getAttribute('data-slide') || '0');
        goToSlide(idx);
      });
    });

    if (gestureArea) {
      var touchStartX = 0;
      gestureArea.addEventListener(
        'touchstart',
        function (e) {
          if (e.touches && e.touches[0]) {
            touchStartX = e.touches[0].clientX;
          }
        },
        {passive: true}
      );

      gestureArea.addEventListener(
        'touchend',
        function (e) {
          if (!e.changedTouches || !e.changedTouches[0]) return;
          var dx = e.changedTouches[0].clientX - touchStartX;
          if (Math.abs(dx) > 40) {
            goToSlide(dx < 0 ? currentSlide + 1 : currentSlide - 1);
          }
        },
        {passive: true}
      );
    }
  }

  /* ========================================================================
     PAGE 2: PROFILES (profiles.html)
     ======================================================================== */
  function initProfilesPage() {
    UrlState.syncThemeColorMeta('#060606');

    var gridEl = document.getElementById('profilesGrid');
    var emptyHintEl = document.getElementById('profilesEmptyHint');
    var toggleEditBtn = document.getElementById('toggleEditBtn');
    var modalEl = document.getElementById('profileModal');
    var modalTitleEl = document.getElementById('profileModalTitle');
    var profileForm = document.getElementById('profileForm');
    var nameInput = document.getElementById('profileNameInput');
    var avatarButtons = Array.from(document.querySelectorAll('.avatar-choice'));
    var onlineSwitch = document.getElementById('onlineSwitch');
    var cancelModalBtn = document.getElementById('cancelModalBtn');

    if (!gridEl) return;

    var DEFAULT_AVATAR = './public/assets/images/avatar-bw.png';
    var profiles = Storage.loadProfiles();
    var isEditMode = profiles.length > 0 && UrlState.getSearchParams().get('edit') === '1';
    var editingProfileId = null;
    var selectedAvatar = DEFAULT_AVATAR;
    var isOnline = true;

    function syncEditToggleUI() {
      if (!toggleEditBtn) return;
      toggleEditBtn.hidden = profiles.length === 0;
      toggleEditBtn.classList.toggle('is-editing', isEditMode);
      toggleEditBtn.setAttribute('aria-pressed', String(isEditMode));
    }
    syncEditToggleUI();

    function updateAvatarPickerUI() {
      avatarButtons.forEach(function (btn) {
        var isMatch = btn.getAttribute('data-avatar') === selectedAvatar;
        btn.classList.toggle('is-selected', isMatch);
      });
    }

    function updateSwitchUI() {
      if (!onlineSwitch) return;
      onlineSwitch.classList.toggle('is-on', isOnline);
      onlineSwitch.setAttribute('aria-checked', String(isOnline));
    }

    function openModal(profileToEdit) {
      if (!modalEl || !nameInput || !modalTitleEl) return;

      if (profileToEdit) {
        editingProfileId = profileToEdit.id;
        modalTitleEl.textContent = 'Edit Profile';
        nameInput.value = profileToEdit.name;
        selectedAvatar = profileToEdit.avatar || DEFAULT_AVATAR;
        isOnline = Boolean(profileToEdit.online);
      } else {
        editingProfileId = null;
        modalTitleEl.textContent = 'Add Profile';
        nameInput.value = '';
        selectedAvatar = DEFAULT_AVATAR;
        isOnline = true;
      }

      updateAvatarPickerUI();
      updateSwitchUI();
      modalEl.classList.add('is-open');
      window.setTimeout(function () {
        nameInput.focus();
      }, 120);
    }

    function closeModal() {
      if (!modalEl) return;
      modalEl.classList.remove('is-open');
    }

    function createAddCard() {
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'profile-card profile-card--add';
      btn.setAttribute('aria-label', 'Add a new profile');
      btn.innerHTML =
        '<span class="add-circle" aria-hidden="true">' +
        '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8">' +
        '<path d="M12 5v14M5 12h14" stroke-linecap="round" />' +
        '</svg>' +
        '</span>' +
        '<span class="add-label">Add a<br />new profile</span>';
      btn.addEventListener('click', function () {
        openModal(null);
      });
      return btn;
    }

    function renderProfiles() {
      if (profiles.length === 0 && isEditMode) {
        isEditMode = false;
        UrlState.updateSingleParam('edit', null, false);
      }
      syncEditToggleUI();
      if (emptyHintEl) {
        emptyHintEl.hidden = profiles.length > 0;
      }
      gridEl.innerHTML = '';
      gridEl.classList.toggle('is-empty', profiles.length === 0);
      gridEl.classList.toggle('is-edit-mode', isEditMode);
      gridEl.appendChild(createAddCard());

      profiles.forEach(function (profile) {
        var card = document.createElement('a');
        card.href = './browse.html?profile=' + encodeURIComponent(profile.id);
        card.className = 'profile-card profile-card--member';
        card.setAttribute('data-profile-id', profile.id);
        if (profile.bg) {
          card.style.background = profile.bg;
        }

        var img = document.createElement('img');
        img.className = 'profile-avatar';
        img.src = profile.avatar;
        img.alt = profile.name + ' profile';
        if (profile.peeking) {
          img.style.height = '32%';
          img.style.objectFit = 'cover';
          img.style.objectPosition = 'top center';
        }

        var pill = document.createElement('span');
        pill.className = 'profile-pill';

        var dot = document.createElement('span');
        dot.className = 'status-dot ' + (profile.online ? 'status-dot--online' : 'status-dot--offline');
        dot.setAttribute('aria-hidden', 'true');

        var nameSpan = document.createElement('span');
        nameSpan.className = 'profile-pill-name';
        nameSpan.textContent = profile.name;

        pill.appendChild(dot);
        pill.appendChild(nameSpan);

        var editOverlay = document.createElement('div');
        editOverlay.className = 'profile-edit-overlay';
        editOverlay.innerHTML =
          '<button type="button" class="edit-badge-btn" aria-label="Rename ' +
          profile.name +
          '">' +
          '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">' +
          '<path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5Z" />' +
          '</svg>' +
          '</button>' +
          '<div class="edit-actions-row">' +
          '<button type="button" class="edit-mini-btn" data-action="toggle">' +
          (profile.online ? 'Set Away' : 'Set Active') +
          '</button>' +
          '<button type="button" class="edit-mini-btn edit-mini-btn--danger" data-action="delete">Delete</button>' +
          '</div>';

        card.addEventListener('click', function (e) {
          if (isEditMode) {
            e.preventDefault();
            var actionBtn = e.target.closest('[data-action]');
            if (actionBtn) {
              var action = actionBtn.getAttribute('data-action');
              if (action === 'toggle') {
                profile.online = !profile.online;
                Storage.saveProfiles(profiles);
                renderProfiles();
              } else if (action === 'delete') {
                profiles = profiles.filter(function (p) {
                  return p.id !== profile.id;
                });
                if (Storage.getActiveProfileId() === profile.id) {
                  Storage.setActiveProfileId('');
                }
                Storage.saveProfiles(profiles);
                renderProfiles();
              }
              return;
            }
            openModal(profile);
            return;
          }

          Storage.setActiveProfileId(profile.id);
          var profilesShell = document.querySelector('.phone-shell');
          if (Loader && profilesShell) Loader.show(profilesShell, 'profilesSettleLoader');
        });

        card.appendChild(img);
        card.appendChild(pill);
        card.appendChild(editOverlay);
        gridEl.appendChild(card);
      });
    }

    if (toggleEditBtn) {
      toggleEditBtn.addEventListener('click', function () {
        isEditMode = !isEditMode;
        toggleEditBtn.classList.toggle('is-editing', isEditMode);
        toggleEditBtn.setAttribute('aria-pressed', String(isEditMode));
        UrlState.updateSingleParam('edit', isEditMode ? '1' : null, false);
        renderProfiles();
      });
    }

    avatarButtons.forEach(function (btn) {
      btn.addEventListener('click', function () {
        selectedAvatar = btn.getAttribute('data-avatar') || selectedAvatar;
        updateAvatarPickerUI();
      });
    });

    if (onlineSwitch) {
      onlineSwitch.addEventListener('click', function () {
        isOnline = !isOnline;
        updateSwitchUI();
      });
    }

    if (cancelModalBtn) {
      cancelModalBtn.addEventListener('click', closeModal);
    }

    if (modalEl) {
      modalEl.addEventListener('click', function (e) {
        if (e.target === modalEl) {
          closeModal();
        }
      });
    }

    if (profileForm) {
      profileForm.addEventListener('submit', function (e) {
        e.preventDefault();
        var trimmedName = (nameInput ? nameInput.value : '').trim();
        if (!trimmedName) return;

        if (editingProfileId) {
          profiles = profiles.map(function (p) {
            return p.id === editingProfileId
              ? Object.assign({}, p, {
                  name: trimmedName,
                  avatar: selectedAvatar,
                  online: isOnline,
                  peeking: false,
                  bg: '#141414',
                })
              : p;
          });
        } else {
          var newId =
            trimmedName.toLowerCase().replace(/[^a-z0-9]+/g, '-') + '-' + Date.now().toString().slice(-4);
          profiles.push({
            id: newId,
            name: trimmedName,
            avatar: selectedAvatar,
            online: isOnline,
            peeking: false,
            bg: '#141414',
          });
        }

        Storage.saveProfiles(profiles);
        closeModal();
        renderProfiles();
      });
    }

    renderProfiles();
    var profilesShell = document.querySelector('.phone-shell');
    if (Loader && profilesShell && isEditMode) {
      Loader.settle(profilesShell, Promise.resolve(), 'profilesSettleLoader', 160);
    }
  }

  /* ========================================================================
     BOOTSTRAP BY PAGE
     ======================================================================== */
  var page = document.body.getAttribute('data-page');
  if (page === 'onboarding') {
    initOnboardingPage();
  } else if (page === 'profiles') {
    initProfilesPage();
  }
})();
