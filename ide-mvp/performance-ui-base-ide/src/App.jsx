import React, { useState, useEffect } from 'react'
import {
  LineChart, Line, BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip,
  Legend, ResponsiveContainer, ComposedChart
} from 'recharts'

function App() {
  const [lineData, setLineData] = useState([])
  const [barData, setBarData] = useState([])
  const [loading, setLoading] = useState(true)

  // 从txt文件读取数据
  useEffect(() => {
    const fetchData = async () => {
      try {
        // 并行请求两个数据文件
        const [lineResponse, barResponse] = await Promise.all([
          fetch('/lineData.txt'),
          fetch('/barData.txt')
        ])

        if (!lineResponse.ok || !barResponse.ok) {
          throw new Error('Failed to fetch data')
        }

        const lineTextData = await lineResponse.text()
        const barTextData = await barResponse.text()

        const parsedLineData = JSON.parse(lineTextData)
        const parsedBarData = JSON.parse(barTextData)

        setLineData(parsedLineData)
        setBarData(parsedBarData)
      } catch (error) {
        console.error('Error fetching data:', error)
        // 错误时生成默认数据
        const generateDefaultData = (count) => {
          return Array.from({ length: count }, (_, index) => ({
            month: (index + 1).toString(),
            value1: Math.floor(Math.random() * 100),
            value2: Math.floor(Math.random() * 100),
          }))
        }
        setLineData(generateDefaultData(12))
        setBarData(generateDefaultData(12))
      } finally {
        setLoading(false)
      }
    }

    fetchData()
  }, [])

  if (loading) {
    return <div className="min-h-screen bg-gray-100 flex items-center justify-center">加载数据中...</div>
  }

  return (
    <div className="min-h-screen bg-gray-100 p-8">
      <div className="grid grid-cols-1 md:grid-cols-2 gap-8 max-w-6xl mx-auto">
        {/* 堆叠折线图 */}
        <div className="bg-white p-4 rounded-lg shadow-md">
          <div className="flex justify-between items-center mb-4">
            <h2 className="text-lg font-medium">堆叠折线图</h2>
            <div className="text-sm text-gray-500">单位：</div>
          </div>
          <div className="h-48">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={lineData}>
                <CartesianGrid strokeDasharray="3 3" stroke="#888888" strokeOpacity={0.65} />
                <XAxis 
                  dataKey="month" 
                  tick={{ fill: '#000000', opacity: 0.6 }} 
                  tickLine={false} 
                />
                <YAxis 
                  domain={[0, 100]} 
                  tick={{ fill: '#000000', opacity: 0.6 }} 
                  tickLine={false} 
                  tickFormatter={(value) => value.toFixed(2)}
                />
                <Tooltip />
                <Legend />
                <Line 
                  type="monotone" 
                  dataKey="value1" 
                  stroke="#5D6FD4" 
                  strokeWidth={2} 
                  dot={{ r: 4, fill: '#1B1B1B', stroke: '#5D6FD4', strokeWidth: 2 }} 
                  activeDot={{ r: 6 }} 
                  name="图例1"
                />
                <Line 
                  type="monotone" 
                  dataKey="value2" 
                  stroke="#00B05D" 
                  strokeWidth={2} 
                  dot={{ r: 4, fill: '#1B1B1B', stroke: '#00B05D', strokeWidth: 2 }} 
                  activeDot={{ r: 6 }} 
                  name="图例2"
                />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* 基础柱形图 */}
        <div className="bg-white p-4 rounded-lg shadow-md">
          <div className="flex justify-between items-center mb-4">
            <h2 className="text-lg font-medium">基础柱形图</h2>
            <div className="text-sm text-gray-500">单位：</div>
          </div>
          <div className="h-48">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={barData}>
                <CartesianGrid strokeDasharray="3 3" stroke="#888888" strokeOpacity={0.65} />
                <XAxis 
                  dataKey="month" 
                  tick={{ fill: '#000000', opacity: 0.6 }} 
                  tickLine={false} 
                />
                <YAxis 
                  domain={[0, 100]} 
                  tick={{ fill: '#000000', opacity: 0.6 }} 
                  tickLine={false} 
                  tickFormatter={(value) => value.toFixed(2)}
                />
                <Tooltip />
                <Bar 
                  dataKey="value1" 
                  fill="#1B1B1B" 
                  opacity={0.5} 
                  radius={[2, 2, 0, 0]} 
                />
                <Bar 
                  dataKey="value2" 
                  fill="#1B1B1B" 
                  opacity={1} 
                  radius={[2, 2, 0, 0]} 
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>
    </div>
  )
}

export default App