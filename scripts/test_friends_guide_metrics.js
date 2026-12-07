'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
const script = fs.readFileSync(path.join(root, 'friends-guide-metrics.js'), 'utf8');
const guide = '/blog/push-up-challenge-app-for-friends';
const endpoint = 'https://us-central1-pushupcheck.cloudfunctions.net/recordFriendsGuideEvent';
const storeLink = (campaign) =>
    'https://apps.apple.com/app/apple-store/id6759138620?pt=128550277&ct=' + campaign + '&mt=8';

function page({ privacy = {}, visible = true, prerender = false, pathname = guide,
    origin = 'https://pushcheck.app', frame = false, offline = false } = {}) {
    const requests = [];
    const handlers = new Map();
    function listen(type, callback) {
        if (!handlers.has(type)) handlers.set(type, []);
        handlers.get(type).push(callback);
    }
    function dispatch(type, event = {}) {
        (handlers.get(type) || []).forEach((callback) => callback({ type, ...event }));
    }
    const document = {
        visibilityState: visible ? 'visible' : 'hidden',
        prerendering: prerender,
        addEventListener: listen
    };
    const window = {
        location: { origin, pathname },
        addEventListener: listen,
        fetch(url, options) {
            requests.push({ url, options: structuredClone(options) });
            return offline ? Promise.reject(new Error('offline')) : Promise.resolve();
        }
    };
    window.top = frame ? {} : window;
    for (const [owner, key] of [[document, 'cookie'], [document, 'referrer'], [window, 'localStorage'],
        [window, 'sessionStorage'], [window.location, 'search']]) {
        Object.defineProperty(owner, key, { get() { throw Error('Unexpected access to ' + key); } });
    }
    const load = () => vm.runInNewContext(script, { window, document, navigator: privacy });
    function activate({ href = storeLink('web_friends_guide'), type = 'click', button = 0,
        isTrusted = true, defaultPrevented = false } = {}) {
        const target = { closest(selector) { assert.equal(selector, 'a[href]'); return href && { href }; } };
        dispatch(type, { target, button, isTrusted, defaultPrevented });
    }
    const events = () => requests.map(({ options }) => JSON.parse(options.body).event);
    load();
    return { activate, dispatch, document, events, load, requests };
}

test('one visible document visit, one first click and separate repeat activations', () => {
    const p = page();
    p.load();
    p.dispatch('visibilitychange');
    p.dispatch('pageshow', { persisted: true });
    p.activate();
    p.activate({ href: storeLink('ai_chatgpt'), type: 'auxclick', button: 1 });
    p.activate({ href: storeLink('ai_claude') });
    p.activate({ href: storeLink('ai_perplexity') });
    assert.deepEqual(p.events(), ['visit', 'first_click', 'click', 'click', 'click']);
    for (const { url, options } of p.requests) {
        assert.equal(url, endpoint);
        assert.deepEqual(options, {
            method: 'POST', headers: { 'Content-Type': 'text/plain;charset=UTF-8' },
            body: JSON.stringify({ event: JSON.parse(options.body).event }), credentials: 'omit',
            referrerPolicy: 'no-referrer', redirect: 'error', keepalive: true
        });
    }
});

test('background and prerendered pages wait until shown', () => {
    const p = page({ visible: false, prerender: true });
    p.dispatch('visibilitychange');
    p.activate();
    p.document.visibilityState = 'visible';
    p.dispatch('visibilitychange');
    assert.deepEqual(p.events(), []);
    p.document.prerendering = false;
    p.dispatch('prerenderingchange');
    p.document.visibilityState = 'hidden';
    p.dispatch('visibilitychange');
    p.activate();
    p.document.visibilityState = 'visible';
    p.dispatch('visibilitychange');
    assert.deepEqual(p.events(), ['visit']);
});

test('privacy signals, other origins, other pages and frames produce no events', () => {
    for (const properties of [
        { privacy: { doNotTrack: '1' } }, { privacy: { globalPrivacyControl: true } },
        { origin: 'https://example.org' }, { pathname: '/' }, { frame: true }
    ]) {
        const p = page(properties);
        p.activate();
        assert.deepEqual(p.events(), []);
    }
    const privacy = {};
    const p = page({ privacy, pathname: guide + '.html' });
    privacy.globalPrivacyControl = true;
    p.activate();
    assert.deepEqual(p.events(), ['visit']);
});

test('excludes scripted, canceled, right-click and unrelated link activations', () => {
    const p = page();
    for (const args of [
        { isTrusted: false }, { defaultPrevented: true }, { button: 1 },
        { type: 'auxclick', button: 2 }, { type: 'auxclick', button: 0 }, { href: null },
        { href: storeLink('web_home') }, { href: storeLink('web_friends_guide') + '&other=1' },
        { href: storeLink('web_friends_guide').replace('apps.apple.com', 'elsewhere.example') },
        { href: '/blog.html' }
    ]) p.activate(args);
    assert.deepEqual(p.events(), ['visit']);
});

test('network failure produces no retry or navigation dependency', async () => {
    const p = page({ offline: true });
    p.activate();
    await new Promise((resolve) => setImmediate(resolve));
    assert.deepEqual(p.events(), ['visit', 'first_click']);
});

test('only the friends guide loads the counter and its four default links remain ordinary anchors', () => {
    const pages = ['.', 'blog', 'guides'].flatMap((dir) =>
        fs.readdirSync(path.join(root, dir)).filter((name) => name.endsWith('.html'))
            .map((name) => path.join(dir, name)));
    const connected = pages.filter((name) =>
        fs.readFileSync(path.join(root, name), 'utf8').includes('/friends-guide-metrics.js'));
    assert.deepEqual(connected, [guide.substring(1) + '.html']);
    const html = fs.readFileSync(path.join(root, connected[0]), 'utf8');
    const anchor = 'href="' + storeLink('web_friends_guide').replaceAll('&', '&amp;') + '"';
    assert.equal(html.split(anchor).length - 1, 4);
});
