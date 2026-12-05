/* eslint-disable react-hooks/exhaustive-deps, @typescript-eslint/no-explicit-any */
'use client';

import { ChevronUp, Search, X } from 'lucide-react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useMemo, useState } from 'react';

import {
  addSearchHistory,
  clearSearchHistory,
  deleteSearchHistory,
  getSearchHistory,
  subscribeToDataUpdates,
} from '@/lib/db.client';
import { SearchResult } from '@/lib/types';

import PageLayout from '@/components/PageLayout';
import VideoCard from '@/components/VideoCard';

type SortOption = 'default' | 'time_desc' | 'year_desc';

// 解析上架/更新时间（兼容 Safari、时间戳及北京时间 UTC+8）
const parseVodTime = (vodTime?: string): number => {
  if (!vodTime) return 0;
  const trimmed = vodTime.trim();
  if (/^\d{10}$/.test(trimmed)) return Number(trimmed) * 1000;
  if (/^\d{13}$/.test(trimmed)) return Number(trimmed);
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    const ts = Date.parse(`${trimmed}T00:00:00+08:00`);
    return Number.isNaN(ts) ? 0 : ts;
  }
  const isoLike = trimmed.replace(' ', 'T');
  const hasTz = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(isoLike);
  const ts = Date.parse(hasTz ? isoLike : `${isoLike}+08:00`);
  return Number.isNaN(ts) ? 0 : ts;
};

// 解析发行年份（无效或 unknown 归零，统一排在后面）
const parseYear = (year?: string): number => {
  if (!year || year === 'unknown') return 0;
  const num = parseInt(year, 10);
  return Number.isNaN(num) ? 0 : num;
};

function SearchPageClient() {
  // 搜索历史
  const [searchHistory, setSearchHistory] = useState<string[]>([]);
  // 返回顶部按钮显示状态
  const [showBackToTop, setShowBackToTop] = useState(false);

  const router = useRouter();
  const searchParams = useSearchParams();
  const [searchQuery, setSearchQuery] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [showResults, setShowResults] = useState(false);
  const [searchResults, setSearchResults] = useState<SearchResult[]>([]);
  // 排序方式：自动记忆到 localStorage
  const [sortBy, setSortBy] = useState<SortOption>('default');

  const handleSortChange = (nextSort: SortOption) => {
    setSortBy(nextSort);
    if (typeof window !== 'undefined') {
      localStorage.setItem('defaultSearchSort', nextSort);
    }
  };

  // 获取默认聚合设置：只读取用户本地设置，默认为 true
  const getDefaultAggregate = () => {
    if (typeof window !== 'undefined') {
      const userSetting = localStorage.getItem('defaultAggregateSearch');
      if (userSetting !== null) {
        return JSON.parse(userSetting);
      }
    }
    return true; // 默认启用聚合
  };

  const [viewMode, setViewMode] = useState<'agg' | 'all'>(() => {
    return getDefaultAggregate() ? 'agg' : 'all';
  });

  // 非聚合模式下的排序结果
  const sortedSearchResults = useMemo(() => {
    const trimmedQuery = searchQuery.trim();
    return [...searchResults].sort((a, b) => {
      if (sortBy === 'time_desc') {
        const timeDiff = parseVodTime(b.vod_time) - parseVodTime(a.vod_time);
        if (timeDiff !== 0) return timeDiff;
        const yearDiff = parseYear(b.year) - parseYear(a.year);
        if (yearDiff !== 0) return yearDiff;
        return a.title.localeCompare(b.title);
      }

      if (sortBy === 'year_desc') {
        const yearDiff = parseYear(b.year) - parseYear(a.year);
        if (yearDiff !== 0) return yearDiff;
        const timeDiff = parseVodTime(b.vod_time) - parseVodTime(a.vod_time);
        if (timeDiff !== 0) return timeDiff;
        return a.title.localeCompare(b.title);
      }

      // 默认排序：标题与搜索词完全一致的排在前面 -> 年份倒序 -> 标题排序
      const aExactMatch = a.title === trimmedQuery;
      const bExactMatch = b.title === trimmedQuery;

      if (aExactMatch && !bExactMatch) return -1;
      if (!aExactMatch && bExactMatch) return 1;

      const yearDiff = parseYear(b.year) - parseYear(a.year);
      if (yearDiff !== 0) return yearDiff;
      return a.title.localeCompare(b.title);
    });
  }, [searchResults, sortBy, searchQuery]);

  // 聚合后的结果（按标题、年份、类型分组，并响应排序选项）
  const aggregatedResults = useMemo(() => {
    const map = new Map<string, SearchResult[]>();
    searchResults.forEach((item) => {
      const key = `${item.title.replaceAll(' ', '')}-${
        item.year || 'unknown'
      }-${item.episodes.length === 1 ? 'movie' : 'tv'}`;
      const arr = map.get(key) || [];
      arr.push(item);
      map.set(key, arr);
    });

    if (sortBy === 'time_desc') {
      map.forEach((arr) => {
        arr.sort((a, b) => parseVodTime(b.vod_time) - parseVodTime(a.vod_time));
      });
    }

    const getGroupLatestTime = (group: SearchResult[]) =>
      group.reduce((max, item) => Math.max(max, parseVodTime(item.vod_time)), 0);

    const normalizedQuery = searchQuery.trim().replaceAll(' ', '');

    return Array.from(map.entries()).sort((a, b) => {
      if (sortBy === 'time_desc') {
        const timeDiff = getGroupLatestTime(b[1]) - getGroupLatestTime(a[1]);
        if (timeDiff !== 0) return timeDiff;
        const yearDiff = parseYear(b[1][0].year) - parseYear(a[1][0].year);
        if (yearDiff !== 0) return yearDiff;
        return a[0].localeCompare(b[0]);
      }

      if (sortBy === 'year_desc') {
        const yearDiff = parseYear(b[1][0].year) - parseYear(a[1][0].year);
        if (yearDiff !== 0) return yearDiff;
        const timeDiff = getGroupLatestTime(b[1]) - getGroupLatestTime(a[1]);
        if (timeDiff !== 0) return timeDiff;
        return a[0].localeCompare(b[0]);
      }

      const aExactMatch = a[1][0].title
        .replaceAll(' ', '')
        .includes(normalizedQuery);
      const bExactMatch = b[1][0].title
        .replaceAll(' ', '')
        .includes(normalizedQuery);

      if (aExactMatch && !bExactMatch) return -1;
      if (!aExactMatch && bExactMatch) return 1;

      const yearDiff = parseYear(b[1][0].year) - parseYear(a[1][0].year);
      if (yearDiff !== 0) return yearDiff;
      return a[0].localeCompare(b[0]);
    });
  }, [searchResults, sortBy, searchQuery]);

  useEffect(() => {
    // 恢复上次记住的排序偏好
    const savedSort = localStorage.getItem('defaultSearchSort');
    if (
      savedSort === 'default' ||
      savedSort === 'time_desc' ||
      savedSort === 'year_desc'
    ) {
      setSortBy(savedSort);
    }

    // 无搜索参数时聚焦搜索框
    !searchParams.get('q') && document.getElementById('searchInput')?.focus();

    // 初始加载搜索历史
    getSearchHistory().then(setSearchHistory);

    // 监听搜索历史更新事件
    const unsubscribe = subscribeToDataUpdates(
      'searchHistoryUpdated',
      (newHistory: string[]) => {
        setSearchHistory(newHistory);
      }
    );

    const getScrollTop = () => {
      return document.body.scrollTop || 0;
    };

    let isRunning = false;
    const checkScrollPosition = () => {
      if (!isRunning) return;

      const scrollTop = getScrollTop();
      const shouldShow = scrollTop > 300;
      setShowBackToTop(shouldShow);

      requestAnimationFrame(checkScrollPosition);
    };

    isRunning = true;
    checkScrollPosition();

    const handleScroll = () => {
      const scrollTop = getScrollTop();
      setShowBackToTop(scrollTop > 300);
    };

    document.body.addEventListener('scroll', handleScroll, { passive: true });

    return () => {
      unsubscribe();
      isRunning = false;
      document.body.removeEventListener('scroll', handleScroll);
    };
  }, []);

  useEffect(() => {
    const query = searchParams.get('q');
    if (query) {
      setSearchQuery(query);
      fetchSearchResults(query);
      addSearchHistory(query);
    } else {
      setShowResults(false);
    }
  }, [searchParams]);

  const fetchSearchResults = async (query: string) => {
    try {
      setIsLoading(true);
      const response = await fetch(
        `/api/search?q=${encodeURIComponent(query.trim())}`
      );
      const data = await response.json();
      setSearchResults(Array.isArray(data.results) ? data.results : []);
      setShowResults(true);
    } catch {
      setSearchResults([]);
    } finally {
      setIsLoading(false);
    }
  };

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = searchQuery.trim().replace(/\s+/g, ' ');
    if (!trimmed) return;

    setSearchQuery(trimmed);
    setIsLoading(true);
    setShowResults(true);

    router.push(`/search?q=${encodeURIComponent(trimmed)}`);
    fetchSearchResults(trimmed);
    addSearchHistory(trimmed);
  };

  const scrollToTop = () => {
    try {
      document.body.scrollTo({
        top: 0,
        behavior: 'smooth',
      });
    } catch {
      document.body.scrollTop = 0;
    }
  };

  const sortOptions: { value: SortOption; label: string }[] = [
    { value: 'default', label: '默认' },
    { value: 'time_desc', label: '最新上架' },
    { value: 'year_desc', label: '发行年份' },
  ];

  return (
    <PageLayout activePath='/search'>
      <div className='px-4 sm:px-10 py-4 sm:py-8 overflow-visible mb-10'>
        {/* 搜索框 */}
        <div className='mb-8'>
          <form onSubmit={handleSearch} className='max-w-2xl mx-auto'>
            <div className='relative'>
              <Search className='absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-gray-400 dark:text-gray-500' />
              <input
                id='searchInput'
                type='text'
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder='搜索电影、电视剧...'
                className='w-full h-12 rounded-lg bg-gray-50/80 py-3 pl-10 pr-4 text-sm text-gray-700 placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-green-400 focus:bg-white border border-gray-200/50 shadow-sm dark:bg-gray-800 dark:text-gray-300 dark:placeholder-gray-500 dark:focus:bg-gray-700 dark:border-gray-700'
              />
            </div>
          </form>
        </div>

        {/* 搜索结果或搜索历史 */}
        <div className='max-w-[95%] mx-auto mt-12 overflow-visible'>
          {isLoading ? (
            <div className='flex justify-center items-center h-40'>
              <div className='animate-spin rounded-full h-8 w-8 border-b-2 border-green-500'></div>
            </div>
          ) : showResults ? (
            <section className='mb-12'>
              {/* 标题 + 排序选项 + 聚合开关 */}
              <div className='mb-8 flex flex-wrap items-center justify-between gap-4'>
                <h2 className='text-xl font-bold text-gray-800 dark:text-gray-200'>
                  搜索结果
                </h2>
                <div className='flex flex-wrap items-center gap-4'>
                  {/* 排序切换 */}
                  <div className='flex items-center rounded-lg bg-gray-100 p-1 dark:bg-gray-800'>
                    {sortOptions.map((option) => (
                      <button
                        key={option.value}
                        type='button'
                        onClick={() => handleSortChange(option.value)}
                        className={`px-3 py-1 text-xs sm:text-sm rounded-md transition-colors ${
                          sortBy === option.value
                            ? 'bg-white text-green-600 font-medium shadow-sm dark:bg-gray-700 dark:text-green-400'
                            : 'text-gray-600 hover:text-gray-900 dark:text-gray-400 dark:hover:text-gray-200'
                        }`}
                      >
                        {option.label}
                      </button>
                    ))}
                  </div>
                  {/* 聚合开关 */}
                  <label className='flex items-center gap-2 cursor-pointer select-none'>
                    <span className='text-sm text-gray-700 dark:text-gray-300'>
                      聚合
                    </span>
                    <div className='relative'>
                      <input
                        type='checkbox'
                        className='sr-only peer'
                        checked={viewMode === 'agg'}
                        onChange={() =>
                          setViewMode(viewMode === 'agg' ? 'all' : 'agg')
                        }
                      />
                      <div className='w-9 h-5 bg-gray-300 rounded-full peer-checked:bg-green-500 transition-colors dark:bg-gray-600'></div>
                      <div className='absolute top-0.5 left-0.5 w-4 h-4 bg-white rounded-full transition-transform peer-checked:translate-x-4'></div>
                    </div>
                  </label>
                </div>
              </div>
              <div
                key={`search-results-${viewMode}`}
                className='justify-start grid grid-cols-3 gap-x-2 gap-y-14 sm:gap-y-20 px-0 sm:px-2 sm:grid-cols-[repeat(auto-fill,_minmax(11rem,_1fr))] sm:gap-x-8'
              >
                {viewMode === 'agg'
                  ? aggregatedResults.map(([mapKey, group]) => {
                      return (
                        <div key={`agg-${mapKey}`} className='w-full'>
                          <VideoCard
                            from='search'
                            items={group}
                            query={
                              searchQuery.trim() !== group[0].title
                                ? searchQuery.trim()
                                : ''
                            }
                          />
                        </div>
                      );
                    })
                  : sortedSearchResults.map((item) => (
                      <div
                        key={`all-${item.source}-${item.id}`}
                        className='w-full'
                      >
                        <VideoCard
                          id={item.id}
                          title={item.title}
                          poster={item.poster}
                          episodes={item.episodes.length}
                          source={item.source}
                          source_name={item.source_name}
                          douban_id={item.douban_id?.toString()}
                          query={
                            searchQuery.trim() !== item.title
                              ? searchQuery.trim()
                              : ''
                          }
                          year={item.year}
                          vod_time={item.vod_time}
                          remarks={item.remarks}
                          from='search'
                          type={item.episodes.length > 1 ? 'tv' : 'movie'}
                        />
                      </div>
                    ))}
                {searchResults.length === 0 && (
                  <div className='col-span-full text-center text-gray-500 py-8 dark:text-gray-400'>
                    未找到相关结果
                  </div>
                )}
              </div>
            </section>
          ) : searchHistory.length > 0 ? (
            <section className='mb-12'>
              <h2 className='mb-4 text-xl font-bold text-gray-800 text-left dark:text-gray-200'>
                搜索历史
                {searchHistory.length > 0 && (
                  <button
                    onClick={() => {
                      clearSearchHistory();
                    }}
                    className='ml-3 text-sm text-gray-500 hover:text-red-500 transition-colors dark:text-gray-400 dark:hover:text-red-500'
                  >
                    清空
                  </button>
                )}
              </h2>
              <div className='flex flex-wrap gap-2'>
                {searchHistory.map((item) => (
                  <div key={item} className='relative group'>
                    <button
                      onClick={() => {
                        setSearchQuery(item);
                        router.push(
                          `/search?q=${encodeURIComponent(item.trim())}`
                        );
                      }}
                      className='px-4 py-2 bg-gray-500/10 hover:bg-gray-300 rounded-full text-sm text-gray-700 transition-colors duration-200 dark:bg-gray-700/50 dark:hover:bg-gray-600 dark:text-gray-300'
                    >
                      {item}
                    </button>
                    <button
                      aria-label='删除搜索历史'
                      onClick={(e) => {
                        e.stopPropagation();
                        e.preventDefault();
                        deleteSearchHistory(item);
                      }}
                      className='absolute -top-1 -right-1 w-4 h-4 opacity-0 group-hover:opacity-100 bg-gray-400 hover:bg-red-500 text-white rounded-full flex items-center justify-center text-[10px] transition-colors'
                    >
                      <X className='w-3 h-3' />
                    </button>
                  </div>
                ))}
              </div>
            </section>
          ) : null}
        </div>
      </div>

      {/* 返回顶部悬浮按钮 */}
      <button
        onClick={scrollToTop}
        className={`fixed bottom-20 md:bottom-6 right-6 z-[500] w-12 h-12 bg-green-500/90 hover:bg-green-500 text-white rounded-full shadow-lg backdrop-blur-sm transition-all duration-300 ease-in-out flex items-center justify-center group ${
          showBackToTop
            ? 'opacity-100 translate-y-0 pointer-events-auto'
            : 'opacity-0 translate-y-4 pointer-events-none'
        }`}
        aria-label='返回顶部'
      >
        <ChevronUp className='w-6 h-6 transition-transform group-hover:scale-110' />
      </button>
    </PageLayout>
  );
}

export default function SearchPage() {
  return (
    <Suspense>
      <SearchPageClient />
    </Suspense>
  );
}
