import {Button} from '@astryxdesign/core/Button';
import {Heading} from '@astryxdesign/core/Heading';
import {Text} from '@astryxdesign/core/Text';
import {Pending} from '../components/Pending';

const PENDING_ACCOUNT = 'P4 帳號畫面接上帳號 API';

/**
 * 帳號與命盤清單。刪除類動作集中在最下方的獨立區塊，與日常操作之間留出明顯空白，
 * 預設是外框樣式，避免誤按。
 */
export function AccountScreen() {
  return (
    <div className="page account-page">
      <Heading level={1}>帳號與命盤</Heading>

      <div className="account-layout">
        <section className="account-block" aria-labelledby="acct-login">
          <Heading level={2} id="acct-login">
            登入
          </Heading>
          <Text color="secondary" display="block">
            用使用者名稱與密碼登入，不需要 email。忘記密碼時請聯絡管理員重設。
          </Text>
          <Pending what="登入與註冊表單" until={PENDING_ACCOUNT} />
        </section>

        <section className="account-block" aria-labelledby="acct-quota">
          <Heading level={2} id="acct-quota">
            AI 額度
          </Heading>
          <Text color="secondary" display="block">
            新帳號的 AI 額度是 0，管理員核可後才能使用 AI 解讀。排盤與查看斷語不受影響。
          </Text>
          <Pending what="你的核可狀態與剩餘額度" until={PENDING_ACCOUNT} />
        </section>

        <section className="account-block account-charts" aria-labelledby="acct-charts">
          <Heading level={2} id="acct-charts">
            我的命盤
          </Heading>
          <Pending what="已保存的命盤與對話紀錄清單" until={PENDING_ACCOUNT} />
        </section>
      </div>

      <section className="danger-zone" aria-labelledby="acct-danger">
        <Heading level={2} id="acct-danger">
          刪除資料
        </Heading>
        <Text color="secondary" display="block">
          出生資料與對話紀錄是你的個人資料。刪除後無法復原。
        </Text>
        <ul className="danger-list">
          <li>
            <div>
              <Text weight="semibold" display="block">刪除單一命盤</Text>
              <Text type="supporting" color="secondary" display="block">在上方清單中，每張命盤各自有刪除按鈕。</Text>
            </div>
          </li>
          <li>
            <div>
              <Text weight="semibold" display="block">清空所有命盤與對話</Text>
              <Text type="supporting" color="secondary" display="block">帳號保留，資料全部刪除。</Text>
            </div>
            <Button label="清空" variant="secondary" isDisabled tooltip="帳號 API 尚未接上" />
          </li>
          <li>
            <div>
              <Text weight="semibold" display="block">刪除帳號</Text>
              <Text type="supporting" color="secondary" display="block">帳號與底下所有命盤、對話一併刪除。</Text>
            </div>
            <Button label="刪除帳號" variant="secondary" isDisabled tooltip="帳號 API 尚未接上" />
          </li>
        </ul>
      </section>
    </div>
  );
}
