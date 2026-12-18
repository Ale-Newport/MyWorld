export const CONSENT = 'an_consent';
export function parseConsent(value) {
    if (!value || !/^v1\.[01]\.[01]$/.test(value))
        return null;
    return { preferences: value[3] === '1', analytics: value[5] === '1' };
}
export function consent() {
    try {
        const value = document.cookie.split(/;\s*/).find(c => c.startsWith(CONSENT + '='))?.split('=')[1];
        return parseConsent(value);
    }
    catch {
        return null;
    }
}
export function saveChoices({ preferences, analytics }) {
    const value = 'v1.' + Number(preferences) + '.' + Number(analytics);
    try {
        document.cookie = CONSENT + '=' + value + '; Path=/; Max-Age=15552000; SameSite=Lax' + (location.protocol === 'https:' ? '; Secure' : '');
    }
    catch { }
    if (!preferences) {
        try {
            for (const key of ['theme', 'worldUnlocked', 'contact-terminal:last-login', 'archipelago-activities-v1',
                'alejandro-world-save-v1', 'alejandro-world2-places-v1', 'helloworld-world2-achievements-v1', 'helloworld-world2-circuit-v1']) {
                localStorage.removeItem(key);
            }
            for (const key of Object.keys(localStorage))
                if (key.startsWith('helloworld-v4-catalunya-laps-'))
                    localStorage.removeItem(key);
        }
        catch { }
    }
    return consent();
}
