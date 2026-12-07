/* This guide sends only aggregate counter increments to PushCheck's Firebase project. */
(() => {
    'use strict';

    const guide = '/blog/push-up-challenge-app-for-friends';
    const { origin, pathname } = window.location;
    if (origin !== 'https://pushcheck.app' || (pathname !== guide && pathname !== guide + '.html') ||
        window.top !== window || typeof window.fetch !== 'function') return;

    function optedOut() {
        return navigator.globalPrivacyControl === true ||
            [navigator.doNotTrack, window.doNotTrack].some((setting) => setting === '1' || setting === 'yes');
    }

    const installed = Symbol.for('pushcheck.friendsGuideMetrics');
    if (document[installed] || optedOut()) return;
    document[installed] = true;

    const endpoint = 'https://us-central1-pushupcheck.cloudfunctions.net/recordFriendsGuideEvent';
    const campaigns = ['web_friends_guide', 'ai_chatgpt', 'ai_claude', 'ai_perplexity'];
    const storeLinks = new Set(campaigns.map((campaign) =>
        'https://apps.apple.com/app/apple-store/id6759138620?pt=128550277&ct=' + campaign + '&mt=8'));
    let visited = false;
    let clicked = false;

    function increment(event) {
        window.fetch(endpoint, {
            method: 'POST',
            headers: { 'Content-Type': 'text/plain;charset=UTF-8' },
            body: JSON.stringify({ event }),
            credentials: 'omit',
            referrerPolicy: 'no-referrer',
            redirect: 'error',
            keepalive: true
        }).catch(() => {}); // Best effort. Retrying could count an accepted request twice.
    }

    function countVisibleVisit() {
        if (document.prerendering || document.visibilityState !== 'visible' || optedOut()) return false;
        if (!visited) {
            visited = true;
            increment('visit');
        }
        return true;
    }

    function countStoreClick(event) {
        if (!event.isTrusted || event.defaultPrevented) return;
        if (event.button !== (event.type === 'auxclick' ? 1 : 0)) return;
        const anchor = event.target.closest?.('a[href]');
        if (!anchor || !storeLinks.has(anchor.href) || !countVisibleVisit()) return;
        increment(clicked ? 'click' : 'first_click');
        clicked = true;
    }

    document.addEventListener('visibilitychange', countVisibleVisit);
    document.addEventListener('prerenderingchange', countVisibleVisit);
    window.addEventListener('click', countStoreClick);
    window.addEventListener('auxclick', countStoreClick);
    countVisibleVisit();
})();
