// Tao phan hoi gia lap theo dung cau truc cua Open-Meteo.
// Dung cho kiem thu va che do demo ngoai tuyen. KHONG phai du bao that.

const HOUR = 3600 * 1000;
const DAY = 24 * HOUR;
const UTC_OFFSET = 7 * HOUR; // gio Viet Nam

const pad = (n) => String(n).padStart(2, '0');
const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));

// Ma WMO 0-3 tuong ung muc do may (cung nguong voi cloudLevel trong core.mjs).
const codeFromCloud = (c) => (c < 10 ? 0 : c < 30 ? 1 : c < 60 ? 2 : 3);

/** Dinh dang thoi diem (ms) thanh chuoi gio dia phuong 'YYYY-MM-DDTHH:MM'. */
export function localIso(ms) {
  const d = new Date(ms + UTC_OFFSET);
  return d.getUTCFullYear() + '-' + pad(d.getUTCMonth() + 1) + '-'
    + pad(d.getUTCDate()) + 'T' + pad(d.getUTCHours()) + ':'
    + pad(d.getUTCMinutes());
}

export function makeOpenMeteoResponse(city, nowMs = Date.now()) {
  const local = nowMs + UTC_OFFSET;
  const dayStart = local - (local % DAY) - UTC_OFFSET; // 00:00 hom nay

  const hourly = {
    time: [], temperature_2m: [], precipitation_probability: [],
    cloud_cover: []
  };
  for (let i = 0; i < 7 * 24; i++) {
    const hour = i % 24;
    const cloud = clamp(Math.round(50 + 40 * Math.sin(i / 9 + city.lon)), 0, 100);
    const temp = 27 + 6 * Math.sin(((hour - 9) / 24) * 2 * Math.PI)
      - (city.lat > 18 ? 3 : 0);
    hourly.time.push(localIso(dayStart + i * HOUR).slice(0, 13) + ':00');
    hourly.temperature_2m.push(Math.round(temp * 10) / 10);
    hourly.cloud_cover.push(cloud);
    hourly.precipitation_probability.push(clamp(Math.round(cloud * 0.8 - 20), 0, 100));
  }

  const daily = {
    time: [], weather_code: [], temperature_2m_max: [], temperature_2m_min: [],
    precipitation_sum: [], precipitation_probability_max: []
  };
  for (let day = 0; day < 7; day++) {
    const t = hourly.temperature_2m.slice(day * 24, day * 24 + 24);
    const p = hourly.precipitation_probability.slice(day * 24, day * 24 + 24);
    const c = hourly.cloud_cover.slice(day * 24, day * 24 + 24);
    const pMax = Math.max(...p);
    const cAvg = c.reduce((a, b) => a + b, 0) / c.length;
    daily.time.push(hourly.time[day * 24].slice(0, 10));
    daily.weather_code.push(pMax > 60 ? 80 : codeFromCloud(cAvg));
    daily.temperature_2m_max.push(Math.max(...t));
    daily.temperature_2m_min.push(Math.min(...t));
    daily.precipitation_sum.push(Math.round(p.reduce((a, b) => a + b, 0) / 40) / 10);
    daily.precipitation_probability_max.push(pMax);
  }

  const i = Math.floor((nowMs - dayStart) / HOUR);
  return {
    _fixture: true,
    current: {
      time: localIso(nowMs),
      temperature_2m: hourly.temperature_2m[i],
      relative_humidity_2m: 70 + (i % 20),
      precipitation: 0,
      cloud_cover: hourly.cloud_cover[i],
      wind_speed_10m: 8.5,
      weather_code: codeFromCloud(hourly.cloud_cover[i])
    },
    hourly,
    daily
  };
}
