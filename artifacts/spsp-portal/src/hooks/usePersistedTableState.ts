import { useState, useEffect, useCallback, useRef } from "react";

export interface PersistedState<TFilters extends Record<string, any>> {
  page: number;
  pageSize: number;
  search: string;
  sortBy?: string;
  filters: TFilters;
}

export function usePersistedTableState<TFilters extends Record<string, any>>(
  storageKey: string,
  defaults: {
    page?: number;
    pageSize?: number;
    search?: string;
    sortBy?: string;
    filters: TFilters;
  }
) {
  const getInitialState = (): PersistedState<TFilters> => {
    if (typeof window === "undefined") {
      return {
        page: defaults.page || 1,
        pageSize: defaults.pageSize || 25,
        search: defaults.search || "",
        sortBy: defaults.sortBy,
        filters: defaults.filters,
      };
    }

    // 1. Try URL parameters
    const searchParams = new URLSearchParams(window.location.search);
    const urlPage = parseInt(searchParams.get("page") || "", 10);
    const urlPageSize = parseInt(searchParams.get("pageSize") || "", 10);
    const urlSearch = searchParams.get("search");
    const urlSortBy = searchParams.get("sortBy");

    // 2. Try SessionStorage
    let saved: Partial<PersistedState<TFilters>> = {};
    try {
      const raw = sessionStorage.getItem(storageKey);
      if (raw) saved = JSON.parse(raw);
    } catch {}

    const initialFilters: any = { ...defaults.filters, ...(saved.filters || {}) };
    for (const [key, defaultVal] of Object.entries(defaults.filters)) {
      const val = searchParams.get(key);
      if (val !== null && val !== undefined) {
        initialFilters[key] = val;
      }
    }

    return {
      page: !isNaN(urlPage) && urlPage > 0 ? urlPage : saved.page || defaults.page || 1,
      pageSize:
        !isNaN(urlPageSize) && urlPageSize > 0
          ? urlPageSize
          : saved.pageSize || defaults.pageSize || 25,
      search: urlSearch !== null ? urlSearch : saved.search || defaults.search || "",
      sortBy: urlSortBy || saved.sortBy || defaults.sortBy,
      filters: initialFilters,
    };
  };

  const [state, setState] = useState<PersistedState<TFilters>>(getInitialState);
  const scrollTimeoutRef = useRef<any>(null);

  // Sync to URL and SessionStorage
  useEffect(() => {
    if (typeof window === "undefined") return;

    try {
      sessionStorage.setItem(storageKey, JSON.stringify(state));
    } catch {}

    const params = new URLSearchParams();
    if (state.page > 1) params.set("page", String(state.page));
    if (state.pageSize !== (defaults.pageSize || 25)) params.set("pageSize", String(state.pageSize));
    if (state.search) params.set("search", state.search);
    if (state.sortBy && state.sortBy !== defaults.sortBy) params.set("sortBy", state.sortBy);

    for (const [k, v] of Object.entries(state.filters)) {
      if (v !== undefined && v !== null && v !== "" && v !== "all" && v !== defaults.filters[k]) {
        params.set(k, String(v));
      }
    }

    const queryString = params.toString();
    const newUrl = queryString ? `${window.location.pathname}?${queryString}` : window.location.pathname;
    window.history.replaceState(null, "", newUrl);
  }, [state, storageKey, defaults.filters, defaults.pageSize, defaults.sortBy]);

  // Track and save window scroll position
  useEffect(() => {
    if (typeof window === "undefined") return;

    const onScroll = () => {
      clearTimeout(scrollTimeoutRef.current);
      scrollTimeoutRef.current = setTimeout(() => {
        try {
          sessionStorage.setItem(`${storageKey}_scrollY`, String(window.scrollY || 0));
        } catch {}
      }, 150);
    };

    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
      clearTimeout(scrollTimeoutRef.current);
    };
  }, [storageKey]);

  // Restore scroll position
  const restoreScroll = useCallback(
    (delayMs = 60) => {
      if (typeof window === "undefined") return;

      setTimeout(() => {
        try {
          const savedY = sessionStorage.getItem(`${storageKey}_scrollY`);
          if (savedY) {
            const y = parseFloat(savedY);
            if (!isNaN(y) && y > 0) {
              window.scrollTo({ top: y, behavior: "instant" });
            }
          }
        } catch {}
      }, delayMs);
    },
    [storageKey]
  );

  const setPage = useCallback((page: number) => {
    setState((prev) => ({ ...prev, page: Math.max(1, page) }));
  }, []);

  const setPageSize = useCallback((pageSize: number) => {
    setState((prev) => ({ ...prev, pageSize, page: 1 }));
  }, []);

  const setSearch = useCallback((search: string) => {
    setState((prev) => ({ ...prev, search, page: 1 }));
  }, []);

  const setSortBy = useCallback((sortBy: string) => {
    setState((prev) => ({ ...prev, sortBy }));
  }, []);

  const setFilter = useCallback((key: keyof TFilters, val: any) => {
    setState((prev) => ({
      ...prev,
      page: 1,
      filters: { ...prev.filters, [key]: val },
    }));
  }, []);

  const resetFilters = useCallback(() => {
    setState({
      page: 1,
      pageSize: defaults.pageSize || 25,
      search: "",
      sortBy: defaults.sortBy,
      filters: defaults.filters,
    });
    try {
      sessionStorage.removeItem(`${storageKey}_scrollY`);
    } catch {}
  }, [defaults, storageKey]);

  return {
    state,
    page: state.page,
    pageSize: state.pageSize,
    search: state.search,
    sortBy: state.sortBy,
    filters: state.filters,
    setPage,
    setPageSize,
    setSearch,
    setSortBy,
    setFilter,
    resetFilters,
    restoreScroll,
  };
}
