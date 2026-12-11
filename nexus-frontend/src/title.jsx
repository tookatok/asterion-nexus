import { createContext, useContext, useEffect } from 'react';

export const TitleContext = createContext(() => {});
// Sets the text in the header while a screen is shown.
export function useTitle(text) {
  const set = useContext(TitleContext);
  useEffect(() => { set(text); }, [set, text]);
}
