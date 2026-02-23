import { useQuery, useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { clawHubApi, userSkillsApi } from '@/lib/api-client';
import type { ClawHubSkill, ClawHubSkillsResponse } from '@startclaw/shared';

const USER_SKILLS_KEY = ['user-skills'] as const;
const PAGE_SIZE = 100;

/** Paginated infinite query — used by the marketplace page. */
export function useSkillsInfinite(category: string | null) {
  return useInfiniteQuery<ClawHubSkillsResponse>({
    queryKey: ['clawhub-skills-paginated', category],
    queryFn: ({ pageParam }) =>
      clawHubApi.listSkills({
        offset: pageParam as number,
        limit: PAGE_SIZE,
        category: category ?? undefined,
      }),
    initialPageParam: 0,
    getNextPageParam: (lastPage, allPages) => {
      const loaded = allPages.reduce((acc, p) => acc + p.skills.length, 0);
      return loaded < lastPage.total ? loaded : undefined;
    },
    staleTime: 60 * 60 * 1000,
  });
}

/** Fetch the current user's saved skills (full objects). */
export function useUserSkills() {
  return useQuery<ClawHubSkill[]>({
    queryKey: USER_SKILLS_KEY,
    queryFn: () => userSkillsApi.get(),
    staleTime: 5 * 60 * 1000,
  });
}

/** Save the current user's selected skills (slugs only). */
export function useSaveUserSkills() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (slugs: string[]) => userSkillsApi.save(slugs),
    onSuccess: (data) => {
      queryClient.setQueryData(USER_SKILLS_KEY, data);
    },
  });
}
