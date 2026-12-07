// The Gambler's League site: upcoming-table felts and dev notes (updates.json is built from CHANGELOG.md).
(function () {
  var SOON = [
    ['holdem', 'black', 'No-Limit Hold’em', 'Live poker room · League Play'],
    ['craps', 'blue', 'Craps', 'Dice pit · opening floor'],
    ['money-wheel', 'blue', 'Big Six Money Wheel', 'Center stage · opening floor'],
    ['baccarat', 'red', 'Punto Banco', 'House card pit · opening floor'],
    ['three-card-poker', 'red', 'Three Card Poker', 'House card pit · opening floor'],
    ['caribbean-stud', 'red', 'Caribbean Stud', 'House card pit · opening floor'],
    ['pai-gow-poker', 'black', 'Pai Gow Poker', 'House card pit · opening floor'],
    ['keno', 'blue', 'Keno', 'Keno lounge · opening floor'],
    ['omaha-hi-lo', 'black', 'Omaha Hi-Lo', 'Poker room · expansion'],
    ['high-chicago', 'red', 'High Chicago', 'Poker room · expansion'],
    ['black-mariah', 'black', 'Black Mariah', 'Poker room · expansion'],
    ['red-dog', 'red', 'Red Dog', 'House game · expansion'],
  ];
  var grid = document.getElementById('felt-grid');
  if (grid) {
    grid.innerHTML = SOON.map(function (t) {
      return '<div class="felt"><img loading="lazy" width="1440" height="900" src="play/assets/tabletops/' + t[1] + '/floor/' + t[0] + '.webp" alt="' + t[2] + ' tabletop in ' + t[1] + ' felt"><b>' + t[2] + '</b><span>' + t[3] + '</span></div>';
    }).join('');
  }

  var list = document.getElementById('notes-list');
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  fetch('updates.json', { cache: 'no-cache' })
    .then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); })
    .then(function (data) {
      list.innerHTML = data.notes.map(function (n) {
        return '<article class="note"><header><span class="v">v' + esc(n.version) + '</span><b>' + esc(n.title) + '</b><span>' + esc(n.dateText) + '</span></header><ul>' +
          n.items.map(function (i) { return '<li>' + esc(i) + '</li>'; }).join('') + '</ul></article>';
      }).join('');
    })
    .catch(function () { list.innerHTML = '<p class="fine">Dev notes are published with each build.</p>'; });
})();
