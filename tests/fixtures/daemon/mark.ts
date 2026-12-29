/** 데몬은 접속 주소가 지정되기 전에 떠야 한다. 주소를 물려받으면 Chrome 을 다시 켠 뒤 옛 주소에 묶인다. */
export const mark = () => {
  process.env.MOCK_DAEMON_SAW = process.env.BU_CDP_WS ?? ''
  return true
}
