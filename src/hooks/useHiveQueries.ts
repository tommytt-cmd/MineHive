import { useQuery } from '@tanstack/react-query';
import { mockApi, type ActivityRecord } from '../lib/mock-api';
export const hiveKeys = {
 activity: ['hive','activity'] as const,
 miners: ['hive','miners'] as const,
 protocol: ['hive','protocol'] as const,
 profile: (address:string) => ['hive','profile',address.toLowerCase(),'rounds'] as const,
};
export const useActivityQuery = () => useQuery<ActivityRecord[]>({queryKey:hiveKeys.activity,queryFn:mockApi.getActivity});
export const useMinersQuery = () => useQuery({queryKey:hiveKeys.miners,queryFn:mockApi.getMiners});
export const useProtocolQuery = () => useQuery({queryKey:hiveKeys.protocol,queryFn:mockApi.getProtocol});
export const useProfileRoundsQuery = (address:string) => useQuery({queryKey:hiveKeys.profile(address),queryFn:()=>mockApi.getProfileRounds(address)});
