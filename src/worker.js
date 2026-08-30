export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.hostname === 'diy.topstier.com' && (url.pathname === '/' || url.pathname === '')) {
      url.pathname = '/workstation-builder/';
      return env.ASSETS.fetch(new Request(url, request));
    }

    return env.ASSETS.fetch(request);
  },
};
