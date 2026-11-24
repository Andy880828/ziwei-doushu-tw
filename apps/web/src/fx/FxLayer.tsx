import {useEffect} from 'react';
import {startFx} from './gate';

/** 全站掛一次（App.tsx）。本身不畫任何東西：閘門成立才在閒置時載入 fx，畫布由 fx 自己放到紙面與命盤上 */
export function FxLayer(): null {
  useEffect(() => startFx(), []);
  return null;
}
