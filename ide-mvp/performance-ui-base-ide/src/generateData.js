// 生成虚假数据并保存到txt文件
import fs from 'fs';
import path from 'path';

// 生成虚假数据
const generateFakeData = (count) => {
  return Array.from({ length: count }, (_, index) => ({
    month: (index + 1).toString(),
    value1: Math.floor(Math.random() * 100),
    value2: Math.floor(Math.random() * 100),
  }));
};

// 生成数据
const lineData = generateFakeData(12);
const barData = generateFakeData(12);

// 保存堆叠折线图数据
const lineDataContent = JSON.stringify(lineData, null, 2);
const lineDataFilePath = './public/lineData.txt';
fs.writeFileSync(lineDataFilePath, lineDataContent, 'utf8');

// 保存基础柱形图数据
const barDataContent = JSON.stringify(barData, null, 2);
const barDataFilePath = './public/barData.txt';
fs.writeFileSync(barDataFilePath, barDataContent, 'utf8');

console.log('数据已生成并保存到以下文件:');
console.log('堆叠折线图数据:', lineDataFilePath);
console.log('基础柱形图数据:', barDataFilePath);
console.log('生成的折线图数据:', lineDataContent);
console.log('生成的柱形图数据:', barDataContent);