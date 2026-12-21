import http from 'k6/http';
import { check, sleep } from 'k6';

const BASE_URL = __ENV.BASE_URL || 'http://host.docker.internal:8080';
const PEAK_VUS = Number(__ENV.PEAK_VUS || 30);

export const options = {
  stages: [
    { duration: '10s', target: Math.min(15, PEAK_VUS) },
    { duration: '20s', target: PEAK_VUS },
    { duration: '20s', target: PEAK_VUS },
    { duration: '10s', target: 0 },
  ],
  thresholds: {
    http_req_duration: ['p(95)<300'],
    http_req_failed: ['rate<0.01'],
    checks: ['rate>0.99'],
  },
};

export default function () {
  const resSummary = http.get(`${BASE_URL}/summary`);
  check(resSummary, {
    'summary status is 200': (r) => r.status === 200,
    'summary has X-Handled-By': (r) => Boolean(r.headers['X-Handled-By'] || r.headers['x-handled-by']),
    'summary has container_id': (r) => {
      try {
        return Boolean(r.json('container_id'));
      } catch (_) {
        return false;
      }
    },
  });

  const resDonations = http.get(`${BASE_URL}/donations`);
  check(resDonations, {
    'donations status is 200': (r) => r.status === 200,
    'donations has X-Handled-By': (r) => Boolean(r.headers['X-Handled-By'] || r.headers['x-handled-by']),
    'donations returns array': (r) => {
      try {
        return Array.isArray(r.json('data'));
      } catch (_) {
        return false;
      }
    },
  });

  sleep(0.2);
}
