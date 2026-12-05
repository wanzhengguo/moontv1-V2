import { NextResponse } from 'next/server';

import { getAvailableApiSites, getCacheTime } from '@/lib/config';
import { getLatestFromApi } from '@/lib/downstream';
import { SearchResult } from '@/lib/types';

export const runtime = 'edge';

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

const isMovieItem = (item: SearchResult): boolean => {
  const typeName = item.type_name || '';
  if (/剧|综艺|动漫|番|纪录|短剧/.test(typeName)) return false;
  if (/电影|片/.test(typeName)) return true;
  return item.episodes.length <= 1;
};

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const pageParam = parseInt(searchParams.get('pg') || '1', 10);
  const page = Number.isNaN(pageParam) || pageParam < 1 ? 1 : pageParam;
  const sourceFilter = searchParams.get('source') || 'all';
  const typeFilter = searchParams.get('type') || 'all';

  try {
    const apiSites = await getAvailableApiSites();
    const targetSites =
      sourceFilter && sourceFilter !== 'all'
        ? apiSites.filter((site) => site.key === sourceFilter)
        : apiSites;

    const results = await Promise.all(
      targetSites.map((site) => getLatestFromApi(site, page, 4000))
    );

    // 过滤掉解析不出 m3u8 播放链接的无效卡片
    let flattenedResults = results
      .flat()
      .filter((item) => item.episodes && item.episodes.length > 0);

    if (typeFilter === 'movie') {
      flattenedResults = flattenedResults.filter(isMovieItem);
    } else if (typeFilter === 'tv') {
      flattenedResults = flattenedResults.filter((item) => !isMovieItem(item));
    }

    flattenedResults.sort(
      (a, b) => parseVodTime(b.vod_time) - parseVodTime(a.vod_time)
    );

    const cacheTime = Math.min(await getCacheTime(), 600);

    return NextResponse.json(
      {
        results: flattenedResults,
        sources: apiSites.map((s) => ({ key: s.key, name: s.name })),
        page,
      },
      {
        headers: {
          'Cache-Control': `public, max-age=${cacheTime}, s-maxage=${cacheTime}`,
          'CDN-Cache-Control': `public, s-maxage=${cacheTime}`,
          'Vercel-CDN-Cache-Control': `public, s-maxage=${cacheTime}`,
        },
      }
    );
  } catch {
    return NextResponse.json({ error: '获取最新上架失败' }, { status: 500 });
  }
}
