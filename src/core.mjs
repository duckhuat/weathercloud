// WeatherCloud VN - logic thuan, khong phu thuoc AWS.
// Tach rieng de chay va kiem thu duoc ngay tren may ca nhan.

export const TTL_SECONDS = 30 * 60; // bo nho dem song 30 phut

export const CITIES = {
  hanoi:    { name: 'Hà Nội',          lat: 21.0285, lon: 105.8542 },
  hcm:      { name: 'TP. Hồ Chí Minh', lat: 10.8231, lon: 106.6297 },
  danang:   { name: 'Đà Nẵng',         lat: 16.0544, lon: 108.2022 },
  hue:      { name: 'Huế',             lat: 16.4637, lon: 107.5909 },
  haiphong: { name: 'Hải Phòng',       lat: 20.8449, lon: 106.6881 },
  cantho:   { name: 'Cần Thơ',         lat: 10.0452, lon: 105.7469 }
};

const CURRENT = [
  'temperature_2m', 'relative_humidity_2m', 'precipitation',
  'cloud_cover', 'wind_speed_10m', 'weather_code'
].join(',');
const HOURLY = [
  'temperature_2m', 'precipitation_probability', 'cloud_cover'
].join(',');
const DAILY = [
  'weather_code', 'temperature_2m_max', 'temperature_2m_min',
  'precipitation_sum', 'precipitation_probability_max'
].join(',');

const WEATHER_TEXT = {
  0: 'Trời quang', 1: 'Ít mây', 2: 'Mây rải rác', 3: 'Nhiều mây',
  45: 'Sương mù', 48: 'Sương mù đóng băng',
  51: 'Mưa phùn nhẹ', 53: 'Mưa phùn', 55: 'Mưa phùn dày',
  56: 'Mưa phùn lạnh', 57: 'Mưa phùn lạnh dày',
  61: 'Mưa nhỏ', 63: 'Mưa vừa', 65: 'Mưa to',
  66: 'Mưa lạnh', 67: 'Mưa lạnh to',
  80: 'Mưa rào nhẹ', 81: 'Mưa rào', 82: 'Mưa rào rất to',
  95: 'Dông', 96: 'Dông kèm mưa đá nhỏ', 99: 'Dông kèm mưa đá lớn'
};

/** Doi ma thoi tiet WMO (do Open-Meteo tra ve) thanh cau tieng Viet. */
export function weatherText(code) {
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return 'Tuyết';
  return WEATHER_TEXT[code] ?? 'Không xác định';
}

/** Phan loai luong may che phu (phan tram) thanh mo ta de doc. */
export function cloudLevel(percent) {
  if (percent == null || Number.isNaN(percent)) return 'Không rõ';
  if (percent < 10) return 'Quang đãng';
  if (percent < 30) return 'Ít mây';
  if (percent < 60) return 'Mây rải rác';
  if (percent < 85) return 'Nhiều mây';
  return 'U ám';
}

/** Dung dia chi goi API Open-Meteo cho mot thanh pho. */
export function buildForecastUrl(city) {
  const params = new URLSearchParams({
    latitude: String(city.lat),
    longitude: String(city.lon),
    current: CURRENT,
    hourly: HOURLY,
    daily: DAILY,
    forecast_days: '7',
    timezone: 'Asia/Bangkok'
  });
  return 'https://api.open-meteo.com/v1/forecast?' + params.toString();
}

function need(condition, message) {
  if (!condition) throw new Error('Du lieu nguon khong hop le: ' + message);
}

/** Rut gon phan hoi cua Open-Meteo thanh cau truc gon cho giao dien. */
export function shapeForecast(city, raw) {
  need(raw && raw.current && raw.hourly && raw.daily, 'thieu khoi du lieu');
  const { current: c, hourly: h, daily: d } = raw;
  need(Array.isArray(h.time) && h.time.length >= 24, 'hourly');
  need(Array.isArray(d.time) && d.time.length > 0, 'daily');

  // Tim vi tri gio hien tai trong chuoi du bao theo gio.
  const hourNow = String(c.time).slice(0, 13) + ':00';
  const start = Math.max(0, h.time.indexOf(hourNow));

  const hourly = h.time.slice(start, start + 24).map((time, i) => ({
    time,
    temp: h.temperature_2m[start + i],
    rainProb: h.precipitation_probability[start + i],
    cloud: h.cloud_cover[start + i]
  }));

  const daily = d.time.map((date, i) => ({
    date,
    code: d.weather_code[i],
    summary: weatherText(d.weather_code[i]),
    min: d.temperature_2m_min[i],
    max: d.temperature_2m_max[i],
    rain: d.precipitation_sum[i],
    rainProb: d.precipitation_probability_max?.[i] ?? null
  }));

  return {
    city: city.name,
    current: {
      time: c.time,
      temperature: c.temperature_2m,
      humidity: c.relative_humidity_2m,
      precipitation: c.precipitation,
      cloudCover: c.cloud_cover,
      cloudLevel: cloudLevel(c.cloud_cover),
      windSpeed: c.wind_speed_10m,
      code: c.weather_code,
      summary: weatherText(c.weather_code)
    },
    hourly,
    daily,
    source: raw._fixture
      ? 'DỮ LIỆU MẪU (chế độ demo, không phải dự báo thật)'
      : 'Weather data by Open-Meteo.com (CC BY 4.0)'
  };
}

const reply = (statusCode, body) => ({
  statusCode,
  headers: {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'public, max-age=60'
  },
  body: JSON.stringify(body)
});

/**
 * Tao ham xu ly yeu cau GET /weather?city=...
 *  - store:     { get(key), put(key, payload, expiresAt) }  (bo nho dem)
 *  - fetchJson: async (url) => doi tuong JSON, nem loi neu that bai
 *  - now:       ham tra ve thoi gian hien tai (ms), de kiem thu duoc
 */
export function createHandler({
  store, fetchJson, now = () => Date.now(), ttlSeconds = TTL_SECONDS,
  log = console
}) {
  return async function handler(event) {
    const key = (event?.queryStringParameters?.city || 'hanoi').toLowerCase();
    const city = CITIES[key];
    if (!city) {
      return reply(400, {
        error: 'Thành phố không được hỗ trợ',
        supported: Object.keys(CITIES)
      });
    }

    const nowSec = Math.floor(now() / 1000);

    // 1. Doc bo nho dem. Loi doc cache khong duoc lam hong yeu cau.
    let cached = null;
    try {
      cached = await store.get(key);
    } catch (e) {
      log.error('Loi doc cache', e);
    }
    if (cached && cached.expiresAt > nowSec) {
      log.log('cache=HIT city=' + key);
      return reply(200, { ...cached.payload, cache: 'HIT' });
    }

    // 2. Cache het han hoac chua co: goi nguon du lieu ben ngoai.
    try {
      const raw = await fetchJson(buildForecastUrl(city));
      const payload = shapeForecast(city, raw);
      payload.updatedAt = new Date(now()).toISOString();
      try {
        await store.put(key, payload, nowSec + ttlSeconds);
      } catch (e) {
        log.error('Loi ghi cache', e);
      }
      log.log('cache=MISS city=' + key);
      return reply(200, { ...payload, cache: 'MISS' });
    } catch (e) {
      // 3. Nguon loi: uu tien tra ban cu con hon la bao loi.
      log.error('Loi nguon du lieu', e);
      if (cached) {
        log.log('cache=STALE city=' + key);
        return reply(200, { ...cached.payload, cache: 'STALE' });
      }
      return reply(502, { error: 'Không lấy được dữ liệu thời tiết' });
    }
  };
}
