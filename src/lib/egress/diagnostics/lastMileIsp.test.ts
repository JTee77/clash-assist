import { describe, expect, it } from "vitest";
import { classifyExitType, inferHosting } from "./exitIp";
import { matchesLastMileIsp, matchesTransitNetwork } from "./lastMileIsp";

describe("最后一公里允许列表", () => {
  it.each([
    ["HKT Limited", "HKT"],
    ["Netvigator", "Netvigator"],
    ["PCCW-HKT", "PCCW-HKT"],
    ["Hong Kong Broadband Network Ltd.", "HKBN"],
    ["AS9269 HKBN", "HKBN ASN"],
    ["AS10103 HK Broadband Network Ltd.", "HKBN 零售 ASN"],
    ["i-CABLE Communications", "i-CABLE"],
    ["SmarTone Mobile Communications Limited", "SmarTone"],
    ["Hutchison Telephone Company Limited", "3HK"],
    ["China Mobile Hong Kong Company Limited", "CMHK"],
    ["SoftBank Corp.", "SoftBank"],
    ["KDDI CORPORATION", "KDDI"],
    ["NTT DOCOMO, INC.", "Docomo"],
    ["OCN", "OCN"],
    ["AS7922 Comcast Cable Communications, LLC", "Comcast"],
    ["Xfinity", "Xfinity"],
    ["Charter Communications Inc", "Charter"],
    ["Verizon Fios", "Verizon Fios"],
    ["AT&T Services, Inc.", "AT&T"],
    ["StarHub Ltd", "StarHub"],
    ["Singapore Telecommunications Limited", "Singtel"],
    ["MyRepublic Ltd", "MyRepublic"],
    ["Chunghwa Telecom Co., Ltd.", "中华电信"],
    ["HiNet", "HiNet"],
    ["FarEasTone Telecommunication", "远传"],
    ["Taiwan Mobile Co., Ltd.", "台湾大哥大"],
    ["China Telecom", "中国电信"],
    ["AS4134 CHINANET-BACKBONE", "CHINANET"],
    ["Deutsche Telekom AG", "DT"],
    ["Telstra Corporation Ltd", "Telstra"],
    ["c-73-15-2-9.hsd1.ca.comcast.net", "已有 rDNS"],
  ])("%s → 最后一公里（%s）", (org) => {
    expect(matchesLastMileIsp(org)).toBe(true);
    expect(inferHosting(org)).toBeNull();
  });

  it.each([
    ["PCCW Global Limited", "PCCW Global 是过境"],
    ["AS3491 PCCW Global", "AS3491"],
    ["PCCW Limited", "光秃的 PCCW 不标"],
    ["PCCW Business Internet Access", "PCCW Business"],
    ["AS4760 PCCW Global", "零售 ASN 碰上 Global 仍沉默"],
    ["HKBN Enterprise Solutions HK Limited", "HKBN 企业"],
    ["NTT Communications Corporation", "没有 OCN 字样的 NTT"],
    ["NTT Docomo Business, Inc.", "企业品牌名"],
    ["NTT America, Inc.", "NTT America"],
    ["Internet Initiative Japan Inc.", "IIJ"],
    ["Verizon Business", "Verizon Business"],
    ["AT&T Business", "AT&T Business"],
    ["Lumen Technologies", "Lumen"],
    ["Level 3 Communications", "Level 3"],
    ["Cogent Communications", "Cogent"],
    ["Hurricane Electric LLC", "HE"],
    ["Chief Telecom Inc.", "Chief 偏 IDC"],
    ["China Telecom IDC", "电信 IDC"],
    ["China Mobile International Limited", "中移国际"],
    ["IT7 Networks Inc", "IT7"],
    ["Cluster Logic Inc", "Cluster Logic"],
    ["Example Corp", "无关组织"],
    ["Netflix 可用", "不从解锁结果推断"],
    ["", "空组织名"],
  ])("%s → 不标（%s）", (org) => {
    expect(matchesLastMileIsp(org)).toBe(false);
  });

  it("空字段不是最后一公里", () => {
    expect(matchesLastMileIsp(null, undefined, "", "  ")).toBe(false);
  });

  it.each([
    ["AS17924", "SmarTone"],
    ["AS2518 BIGLOBE", "BIGLOBE"],
    ["AS9824", "J:COM"],
    ["AS9674", "远传"],
    ["AS24158", "台湾大哥大"],
    ["AS4773", "M1"],
    ["AS9644", "SK Telecom"],
    ["AS17858", "LG U+"],
    ["AS19262", "Verizon Fios"],
    ["AS10796", "Time Warner Cable"],
    ["AS6079", "RCN"],
  ])("%s 是零售 ASN（%s）", (org) => {
    expect(matchesLastMileIsp(org)).toBe(true);
    expect(matchesTransitNetwork(org)).toBe(false);
    expect(classifyExitType(org)).toBe("last-mile");
  });

  it("过境品牌标疑似机房，business 字样本身不标", () => {
    expect(matchesTransitNetwork("PCCW Global Limited")).toBe(true);
    expect(matchesTransitNetwork("Cogent Communications")).toBe(true);
    expect(matchesTransitNetwork("Hurricane Electric LLC")).toBe(true);
    expect(matchesTransitNetwork("NTT America, Inc.")).toBe(true);
    expect(matchesTransitNetwork("AS3356 Lumen")).toBe(true);
    expect(matchesTransitNetwork("AT&T Business")).toBe(false);
    expect(matchesTransitNetwork("HKBN Enterprise Solutions")).toBe(false);
    expect(classifyExitType("Some Business LLC")).toBe("insufficient");
  });

  it("机房关键词和零售名字同时出现时，允许列表仍能认出零售名字", () => {
    expect(matchesLastMileIsp("HKT Datacenter Limited")).toBe(true);
    expect(matchesLastMileIsp("Comcast Cable Communications Hosting")).toBe(true);
    expect(inferHosting("HKT Datacenter Limited")).toBe(true);
    expect(inferHosting("Comcast Cable Communications Hosting")).toBe(true);
  });
});
