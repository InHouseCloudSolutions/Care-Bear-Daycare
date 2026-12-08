import '@testing-library/jest-dom';
import '@testing-library/jest-dom/jest-globals';
import mediaQuery from 'css-mediaquery';
import * as nextRouter from 'next/router';
import { configure } from '@testing-library/react';

// The staff desk and account pages load several mocked requests before they settle.
configure({ asyncUtilTimeout: 3000 });

function createMatchMedia(width) {
  return query => ({
    matches: mediaQuery.match(query, { width }),
    addListener: () => {},
    removeListener: () => {},
  });
}

beforeEach(() => {
  // Suites marked @jest-environment node have no window or document.
  if (typeof window === 'undefined') return;

  window.matchMedia = createMatchMedia(window.innerWidth);
  global.document.createRange = () => ({
    setStart: () => {},
    setEnd: () => {},
    commonAncestorContainer: {
      nodeName: 'BODY',
      ownerDocument: document,
    },
  });

  window.mockedRouter = {
    route: '',
    pathname: '',
    query: '',
    asPath: '',
    // eslint-disable-next-line no-promise-executor-return
    push: jest.fn(() => new Promise(r => r())),
  };

  // eslint-disable-next-line no-import-assign
  nextRouter.useRouter = () => window.mockedRouter;
});
