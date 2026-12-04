// Local asynchronous adapters. Replace these functions with API or chain reads.
export interface ActivityRecord {
 round: number;
 block: number;
 cell: number;
 address: string;
 winners: number;
 deployed: string;
 payload: string | null;
 age: string;
 amount: string;
}

const activityRecords: ActivityRecord[]=Array.from({length:40},(_,i)=>({round:137686-i,block:126461276-i*860,cell:(i*7+7)%25+1,address:`0x${(0xa4a5+i*317).toString(16)}…${(0x1dcd+i*13).toString(16)}`,winners:10-i%4,deployed:(.0531-i*.00031).toFixed(4),payload:i%7===0?(3.2748+i*.01).toFixed(4):null,age:i===0?'Just now':`${i*2} min ago`,amount:(.1842+i*.0131).toFixed(4)}));
const miners=Array.from({length:32},(_,i)=>({id:i,address:i===9?'0x71C4…4a2F':`0x${(0xa4a5+i*719).toString(16)}…${(0x1dcd+i*29).toString(16)}`,rounds:48+i*13,eth:.04+((i*37+13)%107)*.0173,hive:1.2+((i*19+7)%89)*.37,wins:3+(i*17+5)%43}));
const protocolMetrics=[['Total volume','26,783.19','ETH'],['Staking rewards','2,142.65','ETH'],['Payload rewards','555.38','ETH'],['Payloads hit','206',''],['Max supply','500,000','HIVE'],['Total burned','100,440','HIVE'],['Circulating supply','70,039','HIVE'],['Total buybacks','422,282','USD']];
const profileRounds=Array.from({length:24},(_,i)=>({id:137686-i,cells:2+i%5,won:i%3===0,cost:.001*(2+i%5),eth:i%3===0?.0072+i*.0002:0,hive:i%3===0?.75+i*.025:0,time:`${i*2+1} min ago`}));

export const mockApi = {
 getActivity: async (): Promise<ActivityRecord[]> => activityRecords,
 getMiners: async () => miners,
 getProtocol: async () => protocolMetrics,
 getProfileRounds: async (address: string) => {
  if (!address) throw new Error('A wallet address is required.');
  return profileRounds;
 },
};
export type Miner = typeof miners[number];
