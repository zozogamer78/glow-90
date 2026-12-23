// Ajouté par le serveur d'essai seulement : faux GitHub et date choisie (localStorage 'essai.date').
{
  const real = window.fetch, d = localStorage.getItem('essai.date');
  window.fetch = (u, o) => real(String(u).replace('https://api.github.com', location.origin + '/_api'), o);
  if (d) { const R = Date, gap = new R(d).getTime() - R.now(); window.Date = class extends R { constructor(...a) { a.length ? super(...a) : super(R.now() + gap); } static now() { return R.now() + gap; } }; }
}
