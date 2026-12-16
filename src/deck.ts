export const DECK = ['0', '1', '2', '3', '5', '8', '13', '21', '?', 'coffee'] as const;

export const label = (v: string) => (v === 'coffee' ? '☕' : v);

const NAME_KEY = 'spp-name';
export const getSavedName = () => {
  try {
    return localStorage.getItem(NAME_KEY) ?? '';
  } catch {
    return '';
  }
};
export const saveName = (name: string) => {
  try {
    localStorage.setItem(NAME_KEY, name);
  } catch {
    /* ignore */
  }
};

export const navigate = (path: string) => {
  history.pushState(null, '', path);
  dispatchEvent(new PopStateEvent('popstate'));
};
