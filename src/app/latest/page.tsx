'use client';

import { ChevronUp } from 'lucide-react';
import { Suspense, useEffect, useMemo, useState } from 'react';

import { SearchResult } from '@/lib/types';

import PageLayout from '@/components/PageLayout';
import VideoCard from '@/components/VideoCard';

type ContentType = 'all' | 'movie' | 'tv';

interface SourceOption {
  key: string;
  name: string;
}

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

function LatestPageClient() {
  const [items, setItems] = useState<SearchResult[]>([]);
  const [sources, setSources] = useState<SourceOption[]>([]);
  const [selectedType, setSelectedType] = useState<ContentType>('all');
  const [selectedSource, setSelectedSource] = useState<string>('all');
  const [onlyRecent, setOnlyRecent] = useState<boolean>(false);
  const [viewMode, setViewMode] = useState<'agg' | 'all'>('agg');
  const [page, setPage] = useState<number>(1);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [isLoadingMore, setIsLoadingMore] = useState<boolean>(false);
  const [hasMore, setHasMore] = useState<boolean>(true);
  const [showBackToTop, setShowBackToTop] = useState<boolean>(false);

  useEffect(() => {
    const getScrollTop = () => document.body.scrollTop || 0;
    const handleScroll = () => {
      setShowBackToTop(getScrollTop() > 300);
    };
    document.body.addEventListener('scroll', handleScroll, { passive: true });
    return () => {
      document.body.removeEventListener('scroll', handleScroll);
    };
  }, []);

  useEffect(() => {
    let cancelled = false;

    const loadInitial = async () => {
      try {
        setIsLoading(true);
        setPage(1);
        const res = await fetch(
          `/api/latest?pg=1&type=${selectedType}&source=${encodeURIComponent(
            selectedSource
          )}`
        );
        const data = await res.json();
        if (cancelled) return;

        const list: SearchResult[] = Array.isArray(data.results)
          ? data.results
          : [];
        setItems(list);
        if (Array.isArray(data.sources) && data.sources.length > 0) {
          setSources(data.sources);
        }
        setHasMore(list.length > 0);
      } catch {
        if (!cancelled) {
          setItems([]);
          setHasMore(false);
        }
      } finally {
        if (!cancelled) {
          setIsLoading(false);
        }
      }
    };

    loadInitial();
    return () => {
      cancelled = true;
    };
  }, [selectedType, selectedSource]);

  const handleLoadMore = async () => {
    if (isLoadingMore || !hasMore) return;
    const nextPage = page + 1;
    try {
      setIsLoadingMore(true);
      const res = await fetch(
        `/api/latest?pg=${nextPage}&type=${selectedType}&source=${encodeURIComponent(
          selectedSource
        )}`
      );
      const data = await res.json();
      const nextList: SearchResult[] = Array.isArray(data.results)
        ? data.results
        : [];

      if (nextList.length === 0) {
        setHasMore(false);
        return;
      }

      setItems((prev) => {
        const seen = new Set(prev.map((i) => `${i.source}-${i.id}`));
        const merged = [...prev];
        nextList.forEach((item) => {
          const k = `${item.source}-${item.id}`;
          if (!seen.has(k)) {
            seen.add(k);
            merged.push(item);
          }
        });
        return merged.sort(
          (a, b) => parseVodTime(b.vod_time) - parseVodTime(a.vod_time)
        );
      });
      setPage(nextPage);
    } catch {
      setHasMore(false);
    } finally {
      setIsLoadingMore(false);
    }
  };

  // 可选：过滤掉发行年份过旧、仅因站点重采被顶上来的老片
  const filteredItems = useMemo(() => {
    if (!onlyRecent) return items;
    const minYear = new Date().getFullYear() - 1;
    return items.filter((item) => {
      const y = parseInt(item.year || '', 10);
      return !Number.isNaN(y) && y >= minYear;
    });
  }, [items, onlyRecent]);

  // 聚合视图：按片名+年份+类型去重，并保持按最新更新时间倒序
  const aggregatedItems = useMemo(() => {
    const map = new Map<string, SearchResult[]>();
    filteredItems.forEach((item) => {
      const key = `${item.title.replaceAll(' ', '')}-${
        item.year || 'unknown'
      }-${item.episodes.length <= 1 ? 'movie' : 'tv'}`;
      const arr = map.get(key) || [];
      arr.push(item);
      map.set(key, arr);
    });

    map.forEach((arr) => {
      arr.sort((a, b) => parseVodTime(b.vod_time) - parseVodTime(a.vod_time));
    });

    return Array.from(map.entries()).sort(
      (a, b) => parseVodTime(b[1][0].vod_time) - parseVodTime(a[1][0].vod_time)
    );
  }, [filteredItems]);

  const scrollToTop = () => {
    try {
      document.body.scrollTo({ top: 0, behavior: 'smooth' });
    } catch {
      document.body.scrollTop = 0;
    }
  };

  const typeTabs: { value: ContentType; label: string }[] = [
    { value: 'all', label: '全部' },
    { value: 'movie', label: '电影' },
    { value: 'tv', label: '剧集' },
  ];

  return (
    <PageLayout activePath='/latest'>
      <div className='px-4 sm:px-10 py-4 sm:py-8 overflow-visible mb-10'>
        <div className='max-w-[95%] mx-auto'>
          {/* 顶部标题与筛选栏 */}
          <div className='mb-8 flex flex-wrap items-center justify-between gap-4'>
            <h1 className='text-xl sm:text-2xl font-bold text-gray-800 dark:text-gray-200'>
              最新上架
            </h1>

            <div className='flex flex-wrap items-center gap-3 sm:gap-4'>
              {/* 类型切换 */}
              <div className='flex items-center rounded-lg bg-gray-100 p-1 dark:bg-gray-800'>
                {typeTabs.map((tab) => (
                  <button
                    key={tab.value}
                    type='button'
                    onClick={() => setSelectedType(tab.value)}
                    className={`px-3 py-1 text-xs sm:text-sm rounded-md transition-colors ${
                      selectedType === tab.value
                        ? 'bg-white text-green-600 font-medium shadow-sm dark:bg-gray-700 dark:text-green-400'
                        : 'text-gray-600 hover:text-gray-900 dark:text-gray-400 dark:hover:text-gray-200'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              {/* 资源站筛选 */}
              {sources.length > 0 && (
                <select
                  value={selectedSource}
                  onChange={(e) => setSelectedSource(e.target.value)}
                  className='h-8 sm:h-9 rounded-lg bg-gray-100 px-3 text-xs sm:text-sm text-gray-700 focus:outline-none focus:ring-2 focus:ring-green-400 dark:bg-gray-800 dark:text-gray-200'
                >
                  <option value='all'>全部资源站</option>
                  {sources.map((s) => (
                    <option key={s.key} value={s.key}>
                      {s.name}
                    </option>
                  ))}
                </select>
              )}

              {/* 仅看近两年新片开关 */}
              <label className='flex items-center gap-2 cursor-pointer select-none'>
                <span className='text-xs sm:text-sm text-gray-700 dark:text-gray-300'>
                  仅看新片
                </span>
                <div className='relative'>
                  <input
                    type='checkbox'
                    className='sr-only peer'
                    checked={onlyRecent}
                    onChange={() => setOnlyRecent((prev) => !prev)}
                  />
                  <div className='w-9 h-5 bg-gray-300 rounded-full peer-checked:bg-green-500 transition-colors dark:bg-gray-600'></div>
                  <div className='absolute top-0.5 left-0.5 w-4 h-4 bg-white rounded-full transition-transform peer-checked:translate-x-4'></div>
                </div>
              </label>

              {/* 聚合开关 */}
              <label className='flex items-center gap-2 cursor-pointer select-none'>
                <span className='text-xs sm:text-sm text-gray-700 dark:text-gray-300'>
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

          {/* 列表区域 */}
          {isLoading ? (
            <div className='flex justify-center items-center h-40'>
              <div className='animate-spin rounded-full h-8 w-8 border-b-2 border-green-500'></div>
            </div>
          ) : (
            <>
              <div
                key={`latest-grid-${viewMode}`}
                className='justify-start grid grid-cols-3 gap-x-2 gap-y-14 sm:gap-y-20 px-0 sm:px-2 sm:grid-cols-[repeat(auto-fill,_minmax(11rem,_1fr))] sm:gap-x-8'
              >
                {viewMode === 'agg'
                  ? aggregatedItems.map(([mapKey, group]) => (
                      <div key={`agg-${mapKey}`} className='w-full'>
                        <VideoCard from='search' items={group} />
                      </div>
                    ))
                  : filteredItems.map((item) => (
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
                          year={item.year}
                          vod_time={item.vod_time}
                          remarks={item.remarks}
                          from='search'
                          type={item.episodes.length > 1 ? 'tv' : 'movie'}
                        />
                      </div>
                    ))}
                {filteredItems.length === 0 && (
                  <div className='col-span-full text-center text-gray-500 py-8 dark:text-gray-400'>
                    暂无符合条件的最新上架内容
                  </div>
                )}
              </div>

              {/* 加载更多 */}
              {items.length > 0 && hasMore && (
                <div className='mt-12 flex justify-center'>
                  <button
                    type='button'
                    onClick={handleLoadMore}
                    disabled={isLoadingMore}
                    className='px-6 py-2.5 rounded-lg bg-green-500 hover:bg-green-600 disabled:opacity-50 text-white text-sm font-medium shadow-sm transition-colors'
                  >
                    {isLoadingMore ? '加载中...' : '加载更多'}
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      </div>

      {/* 返回顶部按钮 */}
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

export default function LatestPage() {
  return (
    <Suspense>
      <LatestPageClient />
    </Suspense>
  );
}
