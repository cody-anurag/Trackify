import { createContext, useCallback, useContext, useMemo, useState } from 'react';

const DataContext = createContext(null);
export const useData = () => useContext(DataContext);

/** `version` changes whenever something was created, changed or deleted: screens refetch on it. */
export function DataProvider({ children }) {
  const [version, setVersion] = useState(0);
  const bump = useCallback(() => setVersion((v) => v + 1), []);
  const value = useMemo(() => ({ version, bump }), [version, bump]);
  return <DataContext.Provider value={value}>{children}</DataContext.Provider>;
}
