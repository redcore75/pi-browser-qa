// 실제 하네스의 src/daemon/spawn.ts 자리. 실제처럼 확장자 없는 import 를 써서 Pi 의 로더로 읽히는지 본다.
// @ts-ignore 확장자 없는 경로
import { mark } from './mark'
export const ensureDaemon = async () => mark()
