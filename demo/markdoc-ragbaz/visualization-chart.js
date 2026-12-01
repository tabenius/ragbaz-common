import {
  BarController, BarElement, CategoryScale, Chart, Legend, LineController,
  LineElement, LinearScale, PointElement, Tooltip,
} from 'chart.js';
Chart.register(BarController, BarElement, CategoryScale, Legend, LineController, LineElement, LinearScale, PointElement, Tooltip);
const COLORS = Object.freeze(['#2f6f8f', '#b5651d', '#4f7d3a', '#8a4f8f', '#8c2f2f', '#5a5a8c', '#7a5c2e', '#2f7a6f']);
function chart(host, record) {
  const spec = record.data;
  const canvas = document.createElement('canvas');
  canvas.setAttribute('aria-hidden', 'true');
  host.replaceChildren(canvas);
  const bar = spec.type === 'bar';
  const datasets = spec.data.datasets.map((series, index) => {
    const color = COLORS[index % COLORS.length];
    return {
      label: series.label,
      data: series.data,
      backgroundColor: bar ? color : `${color}33`,
      borderColor: color,
      borderWidth: bar ? 0 : 2,
      borderRadius: bar ? 2 : 0,
      pointBackgroundColor: color,
      pointBorderColor: '#ffffff',
      pointRadius: bar ? 0 : 3,
      pointHoverRadius: bar ? 0 : 5,
      tension: 0,
      fill: false,
    };
  });
  const instance = new Chart(canvas, {
    type: spec.type,
    data: { labels: spec.data.labels, datasets },
    options: {
      animation: false,
      responsive: true,
      maintainAspectRatio: false,
      color: '#333333',
      interaction: { mode: 'index', intersect: false },
      layout: { padding: { top: 8, right: 12, bottom: 4, left: 4 } },
      plugins: {
        legend: {
          display: datasets.length > 1,
          labels: { color: '#333333', boxWidth: 12, boxHeight: 12, usePointStyle: false },
        },
        tooltip: { enabled: true },
      },
      scales: {
        x: {
          grid: { display: false },
          ticks: { color: '#333333', autoSkip: true, maxRotation: 0, maxTicksLimit: 12 },
          border: { color: '#888888' },
        },
        y: {
          beginAtZero: bar,
          grid: { color: '#dddddd' },
          ticks: { color: '#444444' },
          border: { color: '#888888' },
        },
      },
    },
  });
  return instance;
}


export function mount(host, record) { const instance = chart(host, record); return () => instance.destroy(); }
