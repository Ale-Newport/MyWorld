import { consent } from '../components/analytics/consent.js';
export const progressStorage = {
    getItem(key) { return consent()?.preferences ? localStorage.getItem(key) : null; },
    setItem(key, value) { if (consent()?.preferences)
        localStorage.setItem(key, value); },
};
