import { BookOpen, ChartNoAxesCombined, Hexagon, LockKeyhole, UserRound } from 'lucide-react';
export const pages = [
 {label:'Mine',to:'/',Icon:Hexagon},
 {label:'Stake',to:'/stake',Icon:LockKeyhole},
 {label:'Explore',to:'/explore',Icon:ChartNoAxesCombined},
 {label:'Profile',to:'/profile',Icon:UserRound},
 {label:'About',to:'/about',Icon:BookOpen},
] as const;
