// Browser entry points leave these hooks empty. The iOS bundle installs native services first.
export const device = {};
export const siteOrigin = () => device.origin || location.origin;
export const siteFetch = (url, options) => device.request && typeof url === 'string' && url.startsWith('/.netlify/functions/')
  ? device.request(url, options)
  : globalThis.fetch(url, options);
