// 曆法資料表。由 packages/engine/tools/gen-calendar-tables.ts 產生，不要手改。
// 來源：lunar-javascript 1.7.7（MIT，© 6tail；授權全文見 packages/engine/LICENSES/lunar-javascript.LICENSE），
// 從上游 clone 的 node_modules 載入後匯出；重跑產生器必須得到逐位元組相同的檔案。
//
// LUNAR_YEAR_CODES：農曆年 LUNAR_FIRST_YEAR 起每年 5 位十六進位，值 = 閏月 × 2^13 + 大小月位元。
//   大小月位元的第 i 位是「該年依時間順序第 i 個月」（閏月排在它所閏的那個月之後）是否 30 天。
//   各年正月初一依序銜接：下一年的正月初一 = 本年正月初一 + 本年總天數。
// JIE_CODES：公曆年 JIE_FIRST_YEAR 起每年 12 個「節」（小寒、立春、驚蟄、清明、立夏、芒種、小暑、立秋、白露、寒露、立冬、大雪）的交節時刻，
//   每個 7 位 36 進位，值 = 相對 JIE_EPOCH 00:00:00 的秒數；時刻是北京時間（UTC+8）的民用時刻，不含時區資訊。

export const LUNAR_FIRST_YEAR = 1899;
export const LUNAR_LAST_YEAR = 2101;
/** LUNAR_FIRST_YEAR 正月初一的公曆日期 */
export const LUNAR_FIRST_NEW_YEAR: readonly [number, number, number] = [1899, 2, 10];
export const LUNAR_YEAR_WIDTH = 5;
export const LUNAR_YEAR_CODES: string = [
  "00ad5116d20075200ea50b64a0064b00a9b095560056a00b59", // 1899–1908
  "05752007520db2500b2500a4b0b4ab002ad0056b04b6900da9", // 1909–1918
  "0fd9200e9200d250ba4d00a56002b6095b5006d400ea905e92", // 1919–1928
  "00e920cd260052b00a570b2b600b5a006d406ec9007490f693", // 1929–1938
  "00a930052b0ca5b00aad0056a09b5500ba400b4905a9300a95", // 1939–1948
  "0f52d0053600aad0b5aa005b200da507d4a00d4a10a9500a97", // 1949–1958
  "005560cab500ad5006d208ea500ea50064a06c9700a9b0f55a", // 1959–1968
  "0056a00b690b75200b5200b250964b00a4b114ab002ad0056d", // 1969–1978
  "0cb6900da900d9209d2500d2515a4d00a56002b60c5b5006d5", // 1979–1988
  "00ea90be9200e9200d2606a5600a57114d60035a006d50b6c9", // 1989–1998
  "00749006930952b0052b00a5b0555a0056a0fb5500ba400b49", // 1999–2008
  "0ba9300a950052d08aad00ab5135aa005d200da50dd4a00d4a", // 2009–2018
  "00c950952e0055600ab5055b2006d20cea5007250064b0ac97", // 2019–2028
  "00cab0055a06ad600b691775200b5200b250da4b00a4b004ab", // 2029–2038
  "0a55b005ad00b6a05b5200d920fd2500d2500a550b4ad004b6", // 2039–2048
  "005b506daa00ec911e9200e9200d260ca5600a57004d6086d5", // 2049–2058
  "007550074906e93006930f52b0052b00a5b0b55a0056a00b65", // 2059–2068
  "0974a00b4a11a9500a950052d0caad00ab5005aa08ba500da5", // 2069–2078
  "00d4a07c9500c960f94e0055600ab50b5b2006d200ea508e4a", // 2079–2088
  "0068b10c97004ab0055b0cad600b6a007520972500b4500a8b", // 2089–2098
  "0549b004ab0e95b", // 2099–2101
].join("");

export const JIE_FIRST_YEAR = 1899;
export const JIE_LAST_YEAR = 2101;
export const JIE_EPOCH: readonly [number, number, number] = [1899, 1, 1];
export const JIE_WIDTH = 7;
export const JIE_CODES: string = [
  "0008z13001rl7k003apzn004upap006fndg0081f3q009nmvr00b9sb900cvdny00eg34u00fzty100hisjl", // 1899
  "00j1cel00kjyhv00m338g00nn2jt00p80o000qtsgv00sg0cw00u25wa00vnrbq00x8gtx00ys7m8010b652", // 1900
  "011tpwz013cbyg014vgq5016fg5x0180eg0019m6cr01b8e8m01cujou01eg51301g0uis01hkldh01j3jzp", // 1901
  "01km3tx01m4pvm01nnukk01p7tue01qsrwo01sejkz01u0r9701vmwl401x8hxd01yt7ja020cylm021vxgd", // 1902
  "023ehgv024x3k5026g86402807b5029l5aa02b6wzv02ct4t002efaae02g0vql02hlldk02j5ceb02kob6v", // 1903
  "02m6v5q02nph8702p8lu302qskzf02sdiyy02tzapm02vlikt02x7o3r02yt9ja030dz3a031xq0a033goq8", // 1904
  "034z8p6036huud0380zk0039kys403b5wrg03crod903edw1b03g01ex03hlmsa03j6cco03kq3ay03m921z", // 1905
  "03nrm2f03pa8ai03qtd4603sdcg403tyai503vk25i03x69tg03ysf5y040e0j0041yq4t043ih660451fzp", // 1906
  "046jzz10482m21049lqp504b5pvb04cqntb04ecfew04fyn2m04hksfy04j6dve04kr3ki04mauoh04nttj2", // 1907
  "04pcdhv04quzip04se42m04ty36a04vj13w04x4srr04yr0k0050d60i051yrf4053jh0r055380p056m6sp", // 1908
  "0584qrd059ncu705b6hhb05cqgp105ebere05fx6j805hjed905j5jtg05kr55n05mbunw05nvllr05peke1", // 1909
  "05qx4f905sfqlm05tyva605viue705x3s8805ypjpw060brb2061xwn8063ji0y06547n5066nyoz0686xk5", // 1910
  "069phms06b83t406cr8gq06eb7jk06fw5ci06hhwv406j44k706kqa2106mbvm406nwlcw06pgcec06qzb4m", // 1911
  "06shv0h06u0h1706vjlmz06x3ksf06yoiqf070aadt071wi6i073inpy075499f076oyz60788q0e079roq5", // 1912
  "07ba8ki07csuj207ebz2y07fvy7r07hgw5r07j2nqc07kovcs07mb0qb07nwm6o07phbws07r131i07sk1wd", // 1913
  "07u2lvf07vl7ws07x4ch007yobke08099hf081v13w083h8tc0853e8n086ozq20889phz089tgqd08bcfpt", // 1914
  "08cuzr408edlqe08fwq4g08hgozf08j1mok08kne6v08m9lwx08nvrfh08phd0h08r22us08slu4208u4t3t", // 1915
  "08vnd6b08x5z7a08yp3m909092gd091u02x093frir0951z99096o4u70989qgb099ug9309be7ef09cx6a9", // 1916
  "09efqbr09fycfw09hhh1c09j1g3609kmdw609m85em09nud3p09pgim709r246x09smtzk09u6l5i09vpk1n", // 1917
  "09x843b09yqq8h0a09uuv0a1ttvc0a3erjn0a50iu90a6mq9j0a88vkc0a9uh320abf6z50acyybg0aehxdh", // 1918
  "0ag0hhs0ahj3ln0aj28550akm73w0am74so0answ6c0apf3q60ar194p0asmuq10au7knk0avrbz60axaayz", // 1919
  "0aysuzz0b0bh020b1ulh20b3ekgu0b4ziat0b6l9vy0b87hn00b9tn520bbf8o80bczygk0bejpo60bg2omg", // 1920
  "0bhl8o40bj3upo0bkmz790bm6y6h0bnrvz50bpdnh10bqzv2y0bsm0gd0bu7lw30bvsblo0bxc2ru0byv1r1", // 1921
  "0c0dlw70c1w82o0c3fcod0c4zboo0c6k9g20c860yf0c9s8np0cbee5w0cczzqj0cekpjp0cg4grc0chnfpq", // 1922
  "0cj5zrc0ckolsh0cm7q8q0cnrp4b0cpcmrq0cqye7u0csklyb0cu6rkt0cvsdb90cxd39m0cywuj80d0ftfl", // 1923
  "0d1ydd90d3gzak0d503oc0d6k2j70d8506r0d9qrmj0dbczd00dcz50e0dekqru0dg5gqx0dhp80n0dj86wb", // 1924
  "0dkqqsq0dm9cp90dnsh3q0dpcg1f0dqxdtr0dsj5dy0du5d5i0dvrirt0dxd4ip0dyxuiy0e0hlvp0e20kv5", // 1925
  "0e3j4uh0e51qrs0e6kv3h0e84tuh0e9prdw0ebbipd0ecxq9c0eejvpo0eg5hef0ehq7hf0ej9z0u0eksy8f", // 1926
  "0embied0enu4e20epd8ns0eqx7a60esi4og0eu3vx90evq3j70exc94b0eyxux10f0il150f22ciu0f3lbnu", // 1927
  "0f53vrz0f6mhra0f85m220f9pkqv0fbai8h0fcw9kl0feih9r0fg4mxu0fhq8qx0fjaysf0fkuq6i0fmdp8s", // 1928
  "0fnw9cp0fpevej0fqxzt90fshyld0fu2w380fvon9z0fxauoq0fyx02h0g0ilpy0g23bqe0g3n35r0g562a0", // 1929
  "0g6omg80g878l70g9qd3l0gbabya0gcv9gz0geh0oq0gg384s0ghpdiy0gjaz7a0gkvpag0gmfgto0gnyg0d", // 1930
  "0gph04n0gqzm3q0gsiqfi0gu2p620gvnmnz0gx9dxl0gyvlha0h0hqys0h23cor0h3o2sr0h57ucf0h6qtj3", // 1931
  "0h89dn30h9rzkw0hbb3u70hcv2ij0hefzzw0hg1ra70hhnyv30hja4d00hkvq0s0hmgg020ho07es0hpj6im", // 1932
  "0hr1qmw0hskcng0hu3h0c0hvnfs50hx8ddl0hyu4sv0i0gcht0i22i2i0i3o3rq0i58tqh0i6sl3m0i8bk6h", // 1933
  "0i9u4bf0ibcqe10icvurw0ieftgr0ig0qv80ihmi290ij8pkp0ikuv220imggs80io16uz0ipkych0ir3xi7", // 1934
  "0ismhnv0iu53p50ivo80y0ix86nx0iyt4020j0ev5b0j212p80j3n8bo0j58u840j6tkfg0j8dbx70j9wayq", // 1935
  "0jbeuxp0jcxgss0jegl1u0jg0jr80jhlha60jj78n40jktgd60jmfm3y0jo182b0jplya10jr5pse0jsooud", // 1936
  "0ju78sw0jvpuml0jx8yu00jysxia0k0dv0b0k1zma00k3ltsj0k57za80k6tl2z0k8eba60k9y2w30kbh23s", // 1937
  "0kczm7w0kei84y0kg1cca0khlax30kj68al0kkrzj10kme7490ko0cp50kplyk80kr6ouc0ksqgkj0ku9fwm", // 1938
  "0kvs02f0kxalxe0kytpzn0l0doec0l1yln20l3kcu20l56kik0l6sq9r0l8eca10l9z2mc0lbiuci0ld1toc", // 1939
  "0lekdvg0lg2zsk0lhm3vy0lj629m0lkqzf40lmcqhe0lnyy1d0lpl3pt0lr6poq0lsrfyn0lub7km0lvu6sf", // 1940
  "0lxcqyi0lyvcyw0m0eh8s0m1yftj0m3jd4e0m5549c0m6rbt40m8dhgg0m9z3fo0mbjtro0md3lg30memkpa", // 1941
  "0mg54vu0mhnqwy0mj6v7k0mkqtrq0mmbqze0mnxhy70mpjpaa0mr5uqi0msrgm70muc7060mvvyuj0mxey9z", // 1942
  "0myxije0n0g4is0n1z8pi0n3j76m0n544cx0n6pvbl0n8c2oq0n9y86u0nbju3w0nd4khh0neoc9v0ng7bmq", // 1943
  "0nhpvtf0nj8hq70nkrlve0nmbkdy0nnwhq70npi8y50nr4gk20nsqm7f0nuc84k0nvwyej0nxgq330nyzpe2", // 1944
  "0o0i9le0o20vka0o3jzrb0o53yaa0o6ovkz0o8amp00o9wu4m0obizkf0od4lbj0oepbhv0og934z0ohs2gr", // 1945
  "0ojamr70okt8uh0omcd520onwbo80oph8vt0or2zx60osp7e00oubcxz0ovwytp0oxhp3z0oz1gt90p0kg4b", // 1946
  "0p230ak0p3lm7x0p54qd80p6ootk0p89m0x0p9vd400pbhkp00pd3qg30pepcj30pga2y50phtuom0pjctxn", // 1947
  "0pkve0d0pmdzu00pnx3wh0pph2bk0pr1zj10psnqlv0pu9y4g0pvw3rt0pxhpsb0pz2g5s0q0m7uw0q2572p", // 1948
  "0q3nr4k0q56cy10q6ph1g0q89fik0q9ucsy0qbg3zd0qd2bkn0qeoh8w0qga3a90qhutqe0qjeljm0qkxkvo", // 1949
  "0qmg50j0qnyqum0qphuv20qr1t630qsmq950qu8h900qvuoq50qxgubz0qz2gc30r0n6u30r26ysv0r3pyc4", // 1950
  "0r58imm0r6r4ie0r8a8gg0r9u6me0rbf3jf0rd0ue80ren1tr0rg97ie0rhutma0rjfk4n0rkzc0c0rmibfu", // 1951
  "0ro0vo90rpjhk60rr2lk60rsmjt20ru7gu10rvt7tu0rxffee0rz1l7l0s0n7eu0s27xy10s3rpry0s5ap4l", // 1952
  "0s6t9be0s8bv8h0s9uzc20sbexp00sczur60sellms0sg7sy60shtygb0sjfkfv0sl0axd0smk2tl0so329n", // 1953
  "0splmjh0sr48j50ssncow0su7b2m0svs83m0sxdyxd0sz067y0t0mbqg0t27xr30t3sobi0t5cgca0t6vfvh", // 1954
  "0t8e03s0t9wlxc0tbfpvl0tczo4k0tekl5y0tg6c4d0thsjls0tjepbe0tl0bgy0tml22w0to4u390tpntly", // 1955
  "0tr6duh0tsoznv0tu83kr0tvs1rx0txcysm0tyyprn0u0kx8n0u272v00u3sovk0u5dfbt0u6x7760u8g6ni", // 1956
  "0u9yqxd0ubhcv10ud0gwv0uekf7d0ug5c9a0uhr3970ujdas90ukzghf0uml2kb0uo5t1y0uppkxd0ur8kd8", // 1957
  "0usr4n80uu9qlz0uvsuo40uxcswl0uyxpty0v0jgob0v25o3p0v3rtsm0v5dfy10v6y6jw0v8hyjt0va0y2n", // 1958
  "0vbjid60vd24aa0vel8ab0vg56h20vhq3ci0vjbu430vky1h40vmk76s0vo5tfu0vpqk4c0vrac3f0vstbi4", // 1959
  "0vubvmr0vvuhel0vxdlc60vyxjkl0w0igll0w247ky0w3qf530w5ckzk0w6y7bm0w8iy2f0wa2q3d0wblpiw", // 1960
  "0wd49n00wemvde0wg5z9r0whpxi70wjaujg0wkwlgo0wmisuz0wo4ygj0wpqkko0wrbb8w0wsv3cz0wue2z6", // 1961
  "0wvwna80wxf94w0wyyd150x0ib520x237zs0x3oys30x5b6550x6xbs40x8ixxk0xa3on50xbngu60xd6gjr", // 1962
  "0xep0w20xg7mow0xhqqgl0xjaof30xkvl6l0xmhc020xo3jip0xpppec0xrbbrq0xsw2ke0xufupv0xvyud0", // 1963
  "0xxhep80xz00k70y0j4en0y232ek0y3nz510y59pvj0y6vx9j0y8i2yx0ya3p720ybofvu0yd87x60yer7gf", // 1964
  "0yg9rr90yhsdou0yjbhp20ykvfv70ymgcp80yo23fi0ypoarm0yragfo0ysw2nq0yugtej0yw0liw0yxjl3w", // 1965
  "0yz25ek0z0krb00z23v9l0z3nte50z58q6q0z6ugup0z8go3n0za2tpk0zbofxd0zd96qj0zesz030zgbyqx", // 1966
  "0zhuj4j0zjd4zd0zkw8tt0zmg6uh0zo13l20zpmu8i0zr91gv0zsv7230zugt9i0zw1k0n0zxlc6b0zz4bt4", // 1967
  "100mw3m1025hwb103olpl1058jqt106tgkz108f7ft10a1exd10bnkpb10d96z010etxpb10gdpst10hwpdr", // 1968
  "10jf9o010kxvi410mgzdm10o0xgr10pluaz10r7l3510stsgj10ufy3i10w1k8d10xmavs10z62yw110p2li", // 1969
  "1127myr113q8w61159ctf116tauw118e7kb119zy7111bm5hj11d8b6611etxf511geo6k11hygc711jhfy7", // 1970
  "11l007611milyd11o1ppw11plno011r6kdk11ssb4311ueil711w0oj011xmb2c11z721m120quad1229tvi", // 1971
  "123se1q125azpp126u3es128e1c2129yy1y12bkosn12d6w7h12et1zh12geod612hzf9l12jj7hn12l2736", // 1972
  "12mkra712o3cz012pmgp012r6en512srbdb12ud23e12vz9hl12xlf9c12z71n0130rslf132bky2133ukpb", // 1973
  "135d517136vqs5138eufu139ys8c13bjosg13d5fe313ermqi13gdsja13hzez413jk60f13l3yhy13mmyfp", // 1974
  "13o5ix613po4qo13r78dn13sr62i13uc2hb13vxsy113xk07013z65yt140rsfh142cjfg143wbsc145fbkx", // 1975
  "146xvzm148ghts149zlk614bjjdf14d4fw014eq6g114gcdsq14hyjnx14jk67014l4x8r14moplm14o7pc8", // 1976
  "14pq9p314r8vjp14srzdl14ubxc814vwtyo14xikhd14z4rns150qxae152cjm5153xal8155h30d15702vd", // 1977
  "158inc015a198x15bkd3n15d4b1k15ep7m815gay2h15hx55l15jjapg15l4x0015mpnzi15o9ggp15psgdd", // 1978
  "15rb0sl15stmki15ucq8q15vwo1x15xhkmm15z3b8n160pil1162boe5163xavl165i1y21671uen168ku9o", // 1979
  "16a3eo516bm0fs16d543h16ep1wi16g9yi416hvp6816jhwjw16l42a616mpol316oafg216pu7qd16rd7i3", // 1980
  "16svrx216uedsb16vxhkj16xhfge16z2c1z170o2nr172a9zs173wfr9175i2411772szw178mla517a5l1f", // 1981
  "17bo5gb17d6rbs17epv2y17g9svt17hupdb17jgfvt17l2n6z17mot1l17oafkv17pv6nl17rez2u17sxyw5", // 1982
  "17ugj9u17vz52617xi8qo17z26hz180n2y31828teu183v0o1185h6hd1872t1f188nk5418a7cj018bqc84", // 1983
  "18d8wg318eri3818galp318hujh818jfg0x18l16md18mne0i18o9jxt18pv6ke18rfxqz18szq7w18uipyr", // 1984
  "18w1a6h18xjvrn18z2zb9190mx2n1927tmw193tk7w195friz1971xb4198njsd19a8awx19bs3h519db3f9", // 1985
  "19etnuq19gc9ku19hvd4819jfaq719l073019mlxhz19o84p919puag019rfwxp19t0o3919ukgpd19w3gpk", // 1986
  "19xm15o19z4mu41a0nq9d1a27npk1a3sjxb1a5eabm1a70hof1a8mnop1aa8ag71abt1rg1adcudg1aevub0", // 1987
  "1ageepu1ahx0fd1ajg3xk1al01h41amkxqv1ao6o4t1apsveu1arf19r1at0nv71aulf261aw57lj1axo7hg", // 1988
  "1az6rwj1b0pdp91b28hcw1b3sf1u1b5dbdv1b6z1op1b8l8sd1ba7eig1bbt11t1bdds9j1bexkvw1bggkux", // 1989
  "1bhz5be1bjhr3c1bl0uo61bmks9k1bo5oj21bpret61brdlws1bszrnw1buleag1bw65n11bxpyf61bz8yjm", // 1990
  "1c0rj2v1c2a4u01c3t8cf1c5d5vu1c6y24t1c8jsft1ca5zkb1cbs5a31cddrtl1ceyj1v1cgibp21ci1bpc", // 1991
  "1cjjw671cl2hwh1cmllew1co5iz81cpqfag1crc5p71csycz31cukito1cw65ek1cxqwlt1czap721d0tp5o", // 1992
  "1d2c9m71d3uvdx1d5dyyw1d6xwlz1d8isyv1da4jdd1dbqqle1ddcwdy1deyiwz1dgja2q1di32nx1djm2od", // 1993
  "1dl4n871dmn93k1do6cqu1dpqad01drb6m51dswww41duj40a1dw59ra1dxqwbv1dzbnkh1e0vg7c1e2eg65", // 1994
  "1e3x0kt1e5fm9f1e6ypqs1e8in9i1ea3ji31ebp9us1edbh5o1eexn681egja0y1ei41hc1ejnu7b1el6u53", // 1995
  "1empegf1eo80161epr3g31erb0zd1esvxbe1euhnrz1ew3v401exq11d1ezbnqp1f0wf361f2g7s91f3z7rc", // 1996
  "1f5hs4s1f70dr91f8jh6v1fa3eps1fbob0e1fda1e71few8mb1fgiegi1fi41411fjosgm1fl8l8e1fmrlc4", // 1997
  "1foa5u91fpsris1frbuvf1fsvs6x1fugo9a1fw2eia1fxolqp1fzarp21g0weij1g2h60x1g40yxz1g5jz6n", // 1998
  "1g72jsl1g8l5j31ga48w61gbo66d1gd925o1geusb71gggzhn1gi35fi1gjos8n1gl9jol1gmtcgf1goccj3", // 1999
  "1gpux161grdirc1gswm741gugjla1gw1fnm1gxn5tm1gz9cz81h0viwz1h2h5qm1h41x7p1h5lq041h74q1q", // 2000
  "1h8nai41ha5w811hbozq41hd8x8m1hetteq1hgfjlb1hi1qn61hjnwf91hl9j4z1hmualp1hoe3hg1hpx3o5", // 2001
  "1hrfo8i1hsya051huhdhx1hw1ayh1hxm7261hz7x6m1i0u45n1i2g9ti1i41wfq1i5mnvi1i76gsd1i8pgzq", // 2002
  "1ia81i71ibqn4w1id9qg41ietnrh1igejth1ii0a0v1ijmh7f1il8n4i1imu9xq1iof1gx1ipyudz1irhukl", // 2003
  "1it0f2x1iuj0pp1iw240q1ixm1c71iz6xg41j0snqy1j2ev041j410wo1j5mnlj1j77ey61j8r7pl1jaa7tl", // 2004
  "1jbsscz1jdbe3q1jeuhja1jgeex51jhzb021jjl1741jl78bm1jmte5l1jof0ug1jpzs7i1jrjkyq1jt2l2h", // 2005
  "1jul5m91jw3rdg1jxmurs1jz6s1v1k0rnz31k2de1n1k3zl5r1k5lr3z1k77e111k8s5nn1kabym31kbuysp", // 2006
  "1kddjay1kew4yc1kgf89z1khz5jr1kjk1i01kl5rl41kmrypk1koe4o31kpzrl51krkj751kt4c411kunc7h", // 2007
  "1kw5wle1kxoi4o1kz7le01l0riog1l2cepq1l3y4vk1l5kc0p1l76hyy1l8s4vk1lacwie1lbwphm1ldfpnu", // 2008
  "1leya3k1lggvn01lhzyv71ljjw4b1ll4s4q1lmqiag1locpeh1lpyv9x1lrki411lt59qs1lup2ts1lw8372", // 2009
  "1lxqnun1lz99jr1m0scta1m2c9yu1m3x5te1m5ivuc1m752vz1m8r8pv1macvih1mbxn451mdhg6u1mf0gjz", // 2010
  "1mgj1711mi1muw1mjkq1z1ml4n3z1mmpiup1mob8tk1mpxfy01mrjlzq1mt59121muq0ru1mw9tu81mxsu4c", // 2011
  "1mzbep71n0u0dc1n2d3n31n3x0td1n5hwot1n73mr61n8ptvv1nabzux1nbxmsd1ndiefj1nf27f91ngl7nk", // 2012
  "1ni3s821njmdyd1nl5hcr1nmpeo31noaama1npw0mv1nri7lo1nt4ddy1nuq0741nwarti1nxukv51nzdl68", // 2013
  "1o0w5sb1o2erhg1o3xurs1o5hrxs1o72nr21o8odp21oaakom1obwqk41odidid1of35b61ogmyj41oi5yyt", // 2014
  "1ojojm81ol759f1omq8gs1ooa5l71opv1fo1orgrgy1ot2ykf1oup4ic1owarfa1oxvj3d1ozfc5p1p0ycgx", // 2015
  "1p2gx1z1p3zior1p5ilwl1p72j1v1p8next1pa950u1pbvc5l1pdhi4d1pf35151pgnwnn1pi7pnh1pjqpwj", // 2016
  "1pl9agx1pmrw4s1poazej1ppuwkv1prfsfq1pt1ih01punpki1pw9vip1pxvige1pzga4x1q103711q2j3if", // 2017
  "1q41o591q5k9vi1q73d6z1q8nadb1qa866a1qbtw4l1qdg35t1qf29341qgnw1i1qi8nsj1qjsgwx1qlbh77", // 2018
  "1qmu1oy1qocn7x1qpvqca1qrfnds1qt0j4o1qum92q1qw8g691qxum9t1qzg9g61r111dg1r2kuko1r43uuu", // 2019
  "1r5mfa61r750pj1r8o3qs1ra80rl1rbswln1rdempe1rf0tw41rgmzyb1ri8n1e1rjtew41rld8371rmw8fu", // 2020
  "1roesz21rpxei01rrghli1rt0emj1rulaen1rw70eu1rxt7h51rzfddy1s110c81s2ls531s45ldz1s5olv6", // 2021
  "1s776jg1s8ps4n1sa8v4x1sbsrxq1sddnf91sezd711sglk7d1si7q8k1sjtddu1sle5dg1smxyru1sogzd4", // 2022
  "1spzk431sri5qx1st18se1sul5ls1sw613a1sxrqul1szdxv51t103y51t2lr4j1t46j1y1t5qcbb1t79cqv", // 2023
  "1t8rxea1taaj171tbtm5x1tddj3t1teyeot1tgk4gi1ti6bdf1tjshbg1tle4ew1tmywbx1toiplg1tq1q0f", // 2024
  "1trkamn1tt2w9g1tulzg61tw5wh01txqs3d1tzchu81u0yoob1u2kuhz1u46hil1u5r9gp1u7b2us1u8u3fp", // 2025
  "1uaco6m1ubv9vk1uded2c1ueya2o1ugj5p81ui4vgl1ujr2ax1uld8371umyv0s1uojmwt1uq3gat1urmgvk", // 2026
  "1ut51km1uunn561uw6q5x1uxqn171uzbim01v0x8f01v2jfdr1v45lcm1v5r8fg1v7c0ci1v8vtob1vaeu6t", // 2027
  "1vbxev31vdg0g11vez3hb1vgj0d61vi3w0c1vjplyo1vlbt2i1vmxz3b1vojm4y1vq4dy71vro75g1vt77l5", // 2028
  "1vups9v1vw8dyn1vxrh5d1vzbe5c1w0w9sy1w2hzom1w446pb1w5qcnk1w7bznu1w8wrgw1wagkny1wbzl30", // 2029
  "1wdi5qy1wf0re41wgjuhi1wi3rcd1wjomt61wlaci61wmwjgh1woipiw1wq4cs21wrp4vh1wt8yak1wurysp", // 2030
  "1wwajel1wxt4x71wzc7x31x0w4rc1x2h0ao1x42q3i1x5ox5f1x7b3bk1x8wqnn1xahirn1xc1c5g1xdkckt", // 2031
  "1xf2x2v1xglihn1xi4lf31xjoi9c1xl9dv41xmv3qn1xohas61xq3guk1xrp4371xt9w6p1xutpmh1xwcq4w", // 2032
  "1xxvapj1xzdw5c1y0wz1y1y2gvtl1y41raz1y5nh2f1y79o1l1y8vu2a1yahh9y1yc29f91ydm30h1yf53qw", // 2033
  "1ygnojj1yi6a4m1yjpd201yl99qf1ymu53a1yofur51yq21pf1yro7r71yt9uzb1yuun3v1ywego41yxxhdd", // 2034
  "1yzg24v1z0ynon1z2hqk31z41n5s1z5mifl1z7880q1z8uexz1zagl2l1zc28g61zdn0o61zf6u7s1zgpuuk", // 2035
  "1zi8fkk1zjr1591zla43r1zmu0t51zoew6c1zq0lud1zrmsry1zt8ytl1zuum3o1zwfe9o1zxz7sh1zzi8er", // 2036
  "2010t4t202jerf2042hud205mepg2077a6h208szu420af6nx20c1cjr20dmznz20f7rr320grlau20iam07", // 2037
  "20jt6sp20lbsec20muvci20oes1520pznc120rlcur20t7jm920utpjk20wfcru20y050020zjyot2112zi0", // 2038
  "212lkbt21445w8215n8rs21775ec218s0qb21adqdv21bzxbn21dm3e721f7qo421gsisu21iccbj21jvcz6", // 2039
  "21ldxq321mwjak21ofm8421pzix921rkebn21t641g21usb0421weh0t21y047k21zkw9a2214pow222nqa5", // 2040
  "2246b0a225owlz2277zls228rwbq22acrmx22byh7022dko1j22f6u1722gsh9c22id9ec22jx2xw22lg3me", // 2041
  "22myoem22oha1h22q0d1q22rk9rt22t553h22uqunr22wd1iu22xz7kq22zkuvv2315n3p232pgot2348hbg", // 2042
  "235r1yb2379ne0238sq7o23acmtu23bxi4v23dj7qb23f5emh23grkqo23id86d23jy0i923lhu5423n0uro", // 2043
  "23ojfcy23q20px23rl3gr23t501923upvd823wbl2s23xxs2n23zjy6g2415ljn242qdua244a7i3245t87g", // 2044
  "247bswb248uecm24adh5u24bxdrm24di93b24f3yr524gq5pk24icbrj24jxz1724lir9724n2kxv24ollre", // 2045
  "24q46lg24rms3x24t5uts24upr7324wam7y24xwblv24ziif92514ojo252qc0b254b4eu255uy7r257dz3m", // 2046
  "258wjyr25af5i525by88y25di4mm25f2znp25gop2x25iavyy25jx27925liprr25n3i6y25onbwd25q6cmi", // 2047
  "25roxd525t7ivw25uqlqe25waiac25xvdh025zh2yo26139su262pfvm264b3b0265vvoq267fpew268yq5j", // 2048
  "26ahavc26bzwd326diz7p26f2vs526gnqx826i9gae26jvmyv26lhswp26n3g9e26oo8oj26q82k626rr3hw", // 2049
  "26t9odc26us9x626wbcqq26xv99l26zg4fi2711tvl272o0nc274a6np275vu1b277gmgh2790gcb27ajh9u", // 2050
  "27c223u27dknke27f3q8y27gnmn027i8hqq27ju78227lge2m27n2k5x27oo7lq27q900b27rstt327tbunx", // 2051
  "27uufh427wd0yh27xw3o427zg02f2810v66282mkpa2848rmu285uxrm287gl6g2891dik28al78n28c4820", // 2052
  "28dmswe28f5ehx28gohdo28i8dxo28jt94428leym928n15i328onbm728q8z0k28rtrca28tdl2f28uwlvy", // 2053
  "28wf6pz28xxs9d28zgv0p2910rem292lmdx2947bon295tif5297fojs2991c4s29am4p729c5ylz29dozhu", // 2054
  "29f7k9s29gq5p629i98d829jt4pv29ldzql29mzp5b29olw0v29q829w29rtpy229teijw29uycg229whd9m", // 2055
  "29xzxya29zijaq2a11lxp2a2lic42a46dgs2a5s2zd2a7e9w22a90g1l2aam3kb2ac6w3b2adqq0d2af9qx0", // 2056
  "2agsbow2aiax2z2ajtzp52aldvzt2amyqxv2aokg8n2aq6myv2arst0o2ateghm2auz9122awj3242ay245v", // 2057
  "2azkp5p2b13apn2b2mdda2b469lf2b5r4g42b7ctpd2b8z0go2bal6m82bc6u7h2bdrmsu2bfbgso2bguhta", // 2058
  "2bid2q32bjvo812blequo2bmyn262bojhw22bq574k2brrdvh2btdk1b2buz7oe2bwk0b52by3u9k2bzmv6s", // 2059
  "2c15g0j2c2o1hq2c474692c5r0h02c7bvdg2c8xkmp2cajrc72cc5xeo2cdrkxs2cfcdim2cgw7hk2cif8g1", // 2060
  "2cjxtau2clgetn2cmzhli2coje1e2cq492x2crpyeh2ctc53k2cuyb452cwjykc2cy4r2y2czol2j2d17m42", // 2061
  "2d2q7192d48sih2d5rv4f2d7brch2d8wm752daibe12dc4i042ddqo0a2dfcbjg2dgx46c2digy9m2djzzdj", // 2062
  "2dlikbg2dn15s02dok8c22dq44hl2drozb92dtaold2duwvei2dwj1lk2dy4p7z2dzphtl2e19bs82e2scqn", // 2063
  "2e4axku2e5tj0s2e7cln12e8whwo2eahcuy2ec328y2edp94r2efbfby2egx2w02eihvep2ek1pat2elkq7j", // 2064
  "2en3b1a2eolwi52eq4z5y2erovfa2et9q932euvff12ewhm2s2ey3s672ezpfrb2f1a8dx2f2u2f12f4d3g6", // 2065
  "2f5vocp2f7e9ua2f8xcgw2fah8oa2fc23h62fdnsnu2ff9zdv2fgw5ll2fihtcx2fk2m5g2flmg9g2fn5h8u", // 2066
  "2foo1zt2fq6na82frppqw2ft9lvp2fuugpo2fwg5zl2fy2csm2fzoj1u2g1a6uj2g2uzoy2g4etus2g5xuvq", // 2067
  "2g7gfn32g8z0wf2gai3aw2gc1zdk2gdmu6c2gf8jfy2gguq852gigwel2gk2k332glncv52gn772d2goq87n", // 2068
  "2gq8t4i2grreiq2gtah0a2guud402gwf7wj2gy0x5k2gzn3ya2h19a612h2uxuf2h4fql12h5zksg2h7im18", // 2069
  "2h917382hajskc2hc2v012hdmqwz2hf7lfz2hgtag12hifh2s2hk1n9o2hlnb2c2hn83y92hory8l2hqazhx", // 2070
  "2hrtkjv2htc6222huv8jn2hwf4ho2hxzz012hzlnz92i17unb2i2u0x92i4fosl2i60hpa2i7kbx62i93d1b", // 2071
  "2ialxy92ic4jf02idnm082if7i652igscxi2iie22k2ik08ra2ilmexk2in82nw2iosvhg2iqcpp22irvqu3", // 2072
  "2itebre2iuwx7w2iwfzt62ixzvys2izkqnn2j16fn32j2sm3e2j4es1p2j60fni2j7l8gs2j952s52jao43c", // 2073
  "2jc6p632jdpaor2jf8d8h2jgs9b72jid3z92jjyt1g2jlkzmy2jn75q12jostf42jqdma12jrxgku2jtghtd", // 2074
  "2juz2sf2jwho702jy0qmx2jzkmno2k15hct2k2r6j52k4ddag2k5zjhy2k7l77w2k9600e2kapu7c2kc8vcr", // 2075
  "2kdrgaf2kfa1p42kgt45i2kid05w2kjxuty2kljjyx2kn5qon2korwux2kqdkj02kryd8s2kti7d42kv18h5", // 2076
  "2kwjtfg2ky2ex62kzlhi22l15dmj2l2q8cr2l4bxi92l5y48r2l7kahh2l95y992laqr1z2lcal7r2ldtmc2", // 2077
  "2lfc79a2lgusnl2lidv352ljxr1h2llilld2ln4al92loqh7z2lqcng82lrybcq2ltj4db2lv2ypm2lwlzvx", // 2078
  "2ly4kqh2lzn5zz2m168az2m2q46c2m4ayp62m5wnpv2m7iufj2m950rl2maqoqh2mcbhse2mdvc562mfedap", // 2079
  "2mgwy3b2mifjal2mjylkl2mlihhu2mn3c5r2mop1cb2mqb85e2mrxeh62mtj2de2mv3vd82mwnpr32my6r0f", // 2080
  "2mzpbxd2n17x772n2qzgj2n4av8q2n5vpnx2n7hekm2n93l4j2napr9q2ncbf312ndw82y2nfg2jz2ngz3zn", // 2081
  "2nihp4c2nk0akc2nljcvl2nn38l82noo2vl2nq9roy2nrvy9u2nti4jj2nv3siz2nwolnv2ny8g5s2nzrhim", // 2082
  "2o1a2jm2o2snxa2o4bq8e2o5vlzu2o7ggcp2o9257y2oaobue2ocai5e2odw65i2ofgzah2oh0tri2oijv2c", // 2083
  "2ok2g112oll1dp2on43ps2oonzjg2oq8ty92oruisk2otgp9t2ov2vdy2owoj7y2oy9c9f2ozt6ql2p1c83z", // 2084
  "2p2ut5v2p4delt2p5wh1j2p7gcz82p917hr2pamwf02pc92xw2pdv92f2pfgwwh2ph1py42pilkgq2pk4lx5", // 2085
  "2pln71h2pn5sg22poouqi2pq8qhe2prtku82ptf9og2pv1g6t2pwnmbr2py9a7f2pzu3bt2q1dxwv2q2wzei", // 2086
  "2q4fkiz2q5y5xc2q7h86o2q913vk2qaly6k2qc7n0v2qdttmn2qffzwk2qh1ntz2qimgvw2qk6bc12qlpcol", // 2087
  "2qn7xq52qoqj4x2qq9lhq2qrthc02qtebt82qv00td2qwm7ja2qy8dvd2qzu1tb2r1eutx2r2yp7u2r4hqij", // 2088
  "2r60bje2r7iwz32r91zds2ralv822rc6pl32rdsedj2rfekuj2rh0qzs2rimew12rk77za2rlr2hc2rna3vl", // 2089
  "2rosoyi2rqbaeh2rrucrv2rte8kd2ruz2vv2rwkrnm2ry6y6b2rzt4fz2s1esif2s2zls82s4jgdu2s62hqe", // 2090
  "2s7l2n92s93nvd2samq2k2sc6ltl2sdrg952sfd57t2sgzbwt2siliag2sk76ed2slrzoc2snbuai2souvo6", // 2091
  "2sqdgla2srw1s12stf3wd2suyzka2swjtxs2sy5iuw2szrpg82t1dvo02t2zjlp2t4kcrf2t647dg2t7n8v3", // 2092
  "2t95tye2taofaz2tc7hio2tdrd6e2tfc7h72tgxwcc2tik2z12tk69a62tlrxau2tncqi02towl4y2tqfmot", // 2093
  "2try7uz2ttgt8f2tuzvdq2twjqw12ty4kzj2tzq9ny2u1cg7c2u2ymjd2u4kao42u654062u7oypv2u9809i", // 2094
  "2uaqlee2uc96rs2uds8y02ufc4gt2ugwyj62uiin4o2uk4tlo2ulqzxq2unco332uoxhes2uqhc2f2us0di0", // 2095
  "2utiyik2uv1ju32uwkm2n2uy4hrk2uzpc242v1b0up2v2x7ec2v4jdp12v651sc2v7pv2z2v99pr62vasr8e", // 2096
  "2vcbca52vdtxlz2vfczuj2vgwvif2vihppo2vk3ecv2vlpkoz2vnbqqu2voxeo42vqi7y62vs22qg2vtl4ea", // 2097
  "2vv3pm22vwmb0c2vy5d6p2vzp8q52w1a2th2w2vrez2w4hxt92w643zk2w7ps0h2w9alck2waug4g2wcdhpi", // 2098
  "2wdw2tg2wfeo3t2wgxq712wihlpq2wk2fwg2wlo4oy2wnabbh2wowhp02wqi5sx2ws2z2y2wtmtr22wv5v9f", // 2099
  "2wwogcs2wy71oh2wzq3tl2x19zd02x2utiw2x4gi8v2x62oqe2x7ouy52x9aixi2xavc412xcf6pi2xdy86v", // 2100
  "2xfgtbf2xgzeqh2xiih022xk2cmp2xln6sj2xn8vh02xov1z82xqh8a82xs2wer2xtnpqn2xv7kfp2xwqly2", // 2101
].join("");
