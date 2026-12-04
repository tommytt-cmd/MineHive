import { createRoute, createRouter, lazyRouteComponent } from '@tanstack/react-router';
import { rootRoute } from './routes/_root';
const routeTree=rootRoute.addChildren([
 createRoute({getParentRoute:()=>rootRoute,path:'/',component:lazyRouteComponent(()=>import('./routes/index'),'App')}),
 createRoute({getParentRoute:()=>rootRoute,path:'/stake',component:lazyRouteComponent(()=>import('./routes/stake'),'Stake')}),
 createRoute({getParentRoute:()=>rootRoute,path:'/explore',component:lazyRouteComponent(()=>import('./routes/explore'),'Explore')}),
 createRoute({getParentRoute:()=>rootRoute,path:'/profile',component:lazyRouteComponent(()=>import('./routes/profile'),'Profile')}),
 createRoute({getParentRoute:()=>rootRoute,path:'/about',component:lazyRouteComponent(()=>import('./routes/about'),'About')}),
]);
export const router=createRouter({routeTree,scrollRestoration:true});
declare module '@tanstack/react-router'{interface Register{router:typeof router}}
