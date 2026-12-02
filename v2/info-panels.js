```js
(function () {
  const drawer = document.getElementById('infoDrawer');
  const titleEl = document.getElementById('infoDrawerTitle');
  const bodyEl = document.getElementById('infoDrawerBody');
  const closeBtn = document.getElementById('infoDrawerClose');
  const featuresBtn = document.getElementById('navFeaturesBtn');
  const faqBtn = document.getElementById('navFaqBtn');

  let activeSection = null;
  let getTrFn = () => ({});

  function renderContent() {
    if (!activeSection) {
      drawer.classList.add('hidden');
      featuresBtn.classList.remove('active');
      faqBtn.classList.remove('active');
      return;
    }

    const t = getTrFn();
    drawer.classList.remove('hidden');
    featuresBtn.classList.toggle('active', activeSection === 'features');
    faqBtn.classList.toggle('active', activeSection === 'faq');

    const grid = document.createElement('div');
    grid.className = 'info-grid';

    if (activeSection === 'features') {
      titleEl.textContent = t.featuresTitle || 'Features';
      (t.featuresList || []).forEach((item) => {
        const card = document.createElement('article');
        card.className = 'info-card';
        card.innerHTML = `<div class="info-card-icon">${item.icon}</div><h3>${item.title}</h3><p>${item.desc}</p>`;
        grid.appendChild(card);
      });
    } else if (activeSection === 'faq') {
      titleEl.textContent = t.faqTitle || 'FAQ';
      (t.faqList || []).forEach((item) => {
        const card = document.createElement('article');
        card.className = 'info-card';
        card.innerHTML = `<h3>${item.q}</h3><p>${item.a}</p>`;
        grid.appendChild(card);
      });
    }

    bodyEl.innerHTML = '';
    bodyEl.appendChild(grid);
  }

  function openOrToggle(section) {
    if (activeSection === section) {
      activeSection = null;
      renderContent();
      return;
    }
    activeSection = section;
    renderContent();
    drawer.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }

  function close() {
    if (!activeSection) return;
    activeSection = null;
    renderContent();
  }

  featuresBtn.addEventListener('click', () => openOrToggle('features'));
  faqBtn.addEventListener('click', () => openOrToggle('faq'));
  closeBtn.addEventListener('click', close);

  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && activeSection) close();
  });

  window.GPXInfoPanels = {
    init(getTr) {
      getTrFn = getTr;
      renderContent();
    },
    refresh() {
      renderContent();
    },
    close
  };
})();
```
