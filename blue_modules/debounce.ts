// https://levelup.gitconnected.com/debounce-in-javascript-improve-your-applications-performance-5b01855e086
// blue_modules/debounce.ts
type DebouncedFunction<A extends unknown[]> = {
  (...args: A): void;
  cancel(): void;
};

const debounce = <A extends unknown[]>(func: (...args: A) => void, wait: number): DebouncedFunction<A> => {
  let timeout: NodeJS.Timeout | null;
  const debouncedFunction = function (this: unknown, ...args: A) {
    const later = () => {
      timeout = null;
      func.apply(this, args);
    };
    if (timeout) {
      clearTimeout(timeout);
    }
    timeout = setTimeout(later, wait);
  };

  debouncedFunction.cancel = () => {
    if (timeout) {
      clearTimeout(timeout);
    }
    timeout = null;
  };

  return debouncedFunction;
};

export default debounce;
