// Giao dien WeatherCloud VN: goi API, ve ket qua. Khong dung innerHTML.
const $ = (id) => document.getElementById(id);

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

const hourLabel = (iso) => iso.slice(11, 13) + 'h';
const dayLabel = (iso) => iso.slice(8, 10) + '/' + iso.slice(5, 7);

function renderNow(data) {
  const c = data.current;
  $('city-name').textContent = data.city;
  $('temp').textContent = Math.round(c.temperature) + '°C';
  $('summary').textContent = c.summary;
  $('cloud-level').textContent = c.cloudLevel + ' (' + c.cloudCover + '%)';
  $('cloud-fill').style.width = c.cloudCover + '%';
  $('humidity').textContent = c.humidity + '%';
  $('wind').textContent = c.windSpeed + ' km/h';
  $('rain-now').textContent = c.precipitation + ' mm';
  $('source').textContent = data.source;
  $('updated').textContent =
    'Cập nhật: ' + new Date(data.updatedAt).toLocaleString('vi-VN');
  $('cache').textContent = 'cache: ' + data.cache;
}

function renderHourly(list) {
  const box = $('hourly');
  box.replaceChildren();
  for (const h of list) {
    const col = el('div', 'hour');
    const bar = el('div', 'h-bar');
    const fill = el('div', 'h-fill');
    fill.style.height = h.cloud + '%';
    fill.title = 'Mây ' + h.cloud + '%';
    bar.append(fill);
    col.append(
      el('span', 'h-temp', Math.round(h.temp) + '°'),
      bar,
      el('span', 'h-cloud', h.cloud + '%'),
      el('span', 'h-rain', h.rainProb == null ? '-' : h.rainProb + '%'),
      el('span', 'h-time', hourLabel(h.time)));
    box.append(col);
  }
}

function renderDaily(list) {
  const body = $('daily');
  body.replaceChildren();
  for (const d of list) {
    const row = el('tr');
    const rain = d.rain + ' mm' + (d.rainProb == null ? '' : ' (' + d.rainProb + '%)');
    row.append(
      el('td', '', dayLabel(d.date)),
      el('td', '', d.summary),
      el('td', '', Math.round(d.min) + ' - ' + Math.round(d.max) + '°C'),
      el('td', '', rain));
    body.append(row);
  }
}

async function load() {
  const status = $('status');
  status.hidden = false;
  status.className = '';
  status.textContent = 'Đang tải…';
  try {
    if (!window.API_URL) throw new Error('chưa cấu hình config.js');
    const city = encodeURIComponent($('city').value);
    const res = await fetch(window.API_URL + '?city=' + city);
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'lỗi máy chủ (' + res.status + ')');
    renderNow(data);
    renderHourly(data.hourly);
    renderDaily(data.daily);
    $('content').hidden = false;
    status.hidden = true;
  } catch (err) {
    status.hidden = false;
    status.className = 'error';
    status.textContent = 'Không tải được dữ liệu: ' + err.message;
  }
}

$('city').addEventListener('change', load);
load();
setInterval(load, 10 * 60 * 1000); // tu lam moi moi 10 phut
