import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  CITIES, TTL_SECONDS, buildForecastUrl, cloudLevel, createHandler,
  shapeForecast, weatherText
} from '../src/core.mjs';
import { makeOpenMeteoResponse } from '../fixtures/openmeteo.mjs';

const T0 = Date.UTC(2026, 10, 27, 3, 15); // 10:15 gio Viet Nam, 27/11/2026
const silent = { log() {}, error() {} };

// Moi bai test tao mot "moi truong gia": cache trong bo nho, dem so lan goi nguon.
function setup({ failUpstream = false, failGet = false, failPut = false } = {}) {
  const env = { time: T0, upstreamCalls: 0, memory: new Map() };
  env.store = {
    async get(key) {
      if (failGet) throw new Error('get loi');
      return env.memory.get(key) ?? null;
    },
    async put(key, payload, expiresAt) {
      if (failPut) throw new Error('put loi');
      env.memory.set(key, { payload, expiresAt });
    }
  };
  env.fetchJson = async (url) => {
    env.upstreamCalls++;
    if (env.failUpstream ?? failUpstream) throw new Error('nguon loi');
    const p = new URL(url).searchParams;
    return makeOpenMeteoResponse(
      { lat: Number(p.get('latitude')), lon: Number(p.get('longitude')) },
      env.time);
  };
  env.handler = createHandler({
    store: env.store, fetchJson: env.fetchJson, now: () => env.time, log: silent
  });
  env.call = async (city) => {
    const res = await env.handler({ queryStringParameters: city ? { city } : {} });
    return { status: res.statusCode, body: JSON.parse(res.body) };
  };
  return env;
}

test('weatherText: doi ma WMO sang tieng Viet', () => {
  assert.equal(weatherText(0), 'Trời quang');
  assert.equal(weatherText(63), 'Mưa vừa');
  assert.equal(weatherText(95), 'Dông');
  assert.equal(weatherText(73), 'Tuyết');
  assert.equal(weatherText(12345), 'Không xác định');
});

test('cloudLevel: phan loai luong may theo nguong', () => {
  assert.equal(cloudLevel(0), 'Quang đãng');
  assert.equal(cloudLevel(9), 'Quang đãng');
  assert.equal(cloudLevel(10), 'Ít mây');
  assert.equal(cloudLevel(45), 'Mây rải rác');
  assert.equal(cloudLevel(70), 'Nhiều mây');
  assert.equal(cloudLevel(100), 'U ám');
  assert.equal(cloudLevel(undefined), 'Không rõ');
});

test('buildForecastUrl: co du tham so va bien ty le may', () => {
  const url = new URL(buildForecastUrl(CITIES.hanoi));
  assert.equal(url.hostname, 'api.open-meteo.com');
  assert.equal(url.searchParams.get('latitude'), '21.0285');
  assert.equal(url.searchParams.get('longitude'), '105.8542');
  assert.match(url.searchParams.get('current'), /cloud_cover/);
  assert.match(url.searchParams.get('hourly'), /precipitation_probability/);
  assert.equal(url.searchParams.get('forecast_days'), '7');
  assert.equal(url.searchParams.get('timezone'), 'Asia/Bangkok');
});

test('shapeForecast: 24 gio, 7 ngay, bat dau tu gio hien tai', () => {
  const out = shapeForecast(CITIES.hanoi, makeOpenMeteoResponse(CITIES.hanoi, T0));
  assert.equal(out.city, 'Hà Nội');
  assert.equal(out.hourly.length, 24);
  assert.equal(out.daily.length, 7);
  assert.equal(out.hourly[0].time, '2026-11-27T10:00');
  assert.equal(out.current.cloudLevel, cloudLevel(out.current.cloudCover));
  assert.ok(out.daily.every((d) => d.min <= d.max));
  assert.match(out.source, /DỮ LIỆU MẪU/);
});

test('shapeForecast: nem loi khi du lieu nguon thieu', () => {
  assert.throws(() => shapeForecast(CITIES.hanoi, {}), /khong hop le/);
  assert.throws(
    () => shapeForecast(CITIES.hanoi, { current: {}, hourly: { time: [] }, daily: {} }),
    /khong hop le/);
});

test('handler: ma thanh pho sai tra ve 400 kem danh sach ho tro', async () => {
  const env = setup();
  const { status, body } = await env.call('abc');
  assert.equal(status, 400);
  assert.deepEqual(body.supported, Object.keys(CITIES));
  assert.equal(env.upstreamCalls, 0); // khong goi nguon ngoai voi du lieu sai
});

test('handler: khong co tham so thi mac dinh Ha Noi', async () => {
  const env = setup();
  const { status, body } = await env.call();
  assert.equal(status, 200);
  assert.equal(body.city, 'Hà Nội');
});

test('cache: lan dau MISS, lan sau HIT va khong goi nguon them', async () => {
  const env = setup();
  const first = await env.call('hanoi');
  const second = await env.call('hanoi');
  assert.equal(first.body.cache, 'MISS');
  assert.equal(second.body.cache, 'HIT');
  assert.equal(env.upstreamCalls, 1);
  assert.equal(env.memory.get('hanoi').expiresAt, T0 / 1000 + TTL_SECONDS);
});

test('cache: het han sau 30 phut thi goi nguon lai', async () => {
  const env = setup();
  await env.call('hue');
  env.time += (TTL_SECONDS - 1) * 1000;
  assert.equal((await env.call('hue')).body.cache, 'HIT');
  env.time += 2 * 1000;
  assert.equal((await env.call('hue')).body.cache, 'MISS');
  assert.equal(env.upstreamCalls, 2);
});

test('cache: moi thanh pho co bo nho dem rieng', async () => {
  const env = setup();
  await env.call('hanoi');
  const other = await env.call('hcm');
  assert.equal(other.body.cache, 'MISS');
  assert.equal(env.upstreamCalls, 2);
});

test('nguon loi + co ban cu: tra STALE', async () => {
  const env = setup();
  await env.call('danang');
  env.time += (TTL_SECONDS + 60) * 1000;
  env.failUpstream = true;
  const { status, body } = await env.call('danang');
  assert.equal(status, 200);
  assert.equal(body.cache, 'STALE');
});

test('nguon loi + chua co ban cu: tra 502', async () => {
  const env = setup({ failUpstream: true });
  const { status, body } = await env.call('cantho');
  assert.equal(status, 502);
  assert.match(body.error, /Không lấy được/);
});

test('nguon tra du lieu hong: tra 502, khong ghi cache', async () => {
  const env = setup();
  env.fetchJson = async () => ({ current: {}, hourly: {}, daily: {} });
  env.handler = createHandler({
    store: env.store, fetchJson: env.fetchJson, now: () => env.time, log: silent
  });
  const { status } = await env.call('hanoi');
  assert.equal(status, 502);
  assert.equal(env.memory.size, 0);
});

test('loi doc cache van phuc vu duoc tu nguon ngoai', async () => {
  const env = setup({ failGet: true });
  const { status, body } = await env.call('hanoi');
  assert.equal(status, 200);
  assert.equal(body.cache, 'MISS');
});

test('loi ghi cache van tra du lieu cho nguoi dung', async () => {
  const env = setup({ failPut: true });
  const { status, body } = await env.call('hanoi');
  assert.equal(status, 200);
  assert.equal(body.cache, 'MISS');
});

test('tai: 4320 yeu cau trong 24 gio chi goi nguon toi da 288 lan', async () => {
  const env = setup();
  const keys = Object.keys(CITIES);
  for (let i = 0; i < 4320; i++) { // cu 20 giay co mot yeu cau
    env.time = T0 + i * 20 * 1000;
    await env.call(keys[i % keys.length]);
  }
  // 6 thanh pho x 48 chu ky 30 phut = 288 (khop phep tinh o muc 4.2)
  assert.ok(env.upstreamCalls <= 288, 'so lan goi nguon: ' + env.upstreamCalls);
  assert.ok(env.upstreamCalls >= 6, 'phai co goi nguon');
});
