// waveform-canvas2d.ts
export type WaveformBin = { min: number; max: number; rms: number };

export class WaveformCanvas2D {
    public cameraX = 0;
    public zoom = 1.0;
    public totalBins = 0;
    public verticalZoom = 1.0;

    private canvas: HTMLCanvasElement;
    private ctx: CanvasRenderingContext2D;
    private bins: WaveformBin[] = [];
    private dpr: number;

    constructor(canvas: HTMLCanvasElement) {
        this.canvas = canvas;
        this.ctx = canvas.getContext('2d')!;
        this.dpr = Math.max(1, window.devicePixelRatio || 1);
        this.resizeCanvas();
        window.addEventListener('resize', () => this.resizeCanvas());
    }

    public resizeCanvas() {
        const rect = this.canvas.getBoundingClientRect();
        const cssWidth = Math.max(1, Math.floor(rect.width));
        const cssHeight = Math.max(1, Math.floor(rect.height));
        
        // Guarda DPR atual (pode mudar se o usuário arrasta a janela entre monitores)
        this.dpr = Math.max(1, window.devicePixelRatio || 1);
        
        const realWidth = Math.floor(cssWidth * this.dpr);
        const realHeight = Math.floor(cssHeight * this.dpr);
        
        // Só reconfigura se realmente mudou, para não invalidar o contexto à toa
        if (this.canvas.width !== realWidth || this.canvas.height !== realHeight) {
            this.canvas.width = realWidth;
            this.canvas.height = realHeight;
        }
        
        this.render();
    }

    public setData(bins: WaveformBin[]) {
        this.bins = bins;
        this.totalBins = bins.length;
        if (this.canvas.width) {
            this.zoom = this.canvas.width / this.totalBins;
        } else {
            this.zoom = 1;
        }
        this.cameraX = 0;
        this.render();
    }

    public updateVerticalZoom(zoom: number) {
        this.verticalZoom = Math.max(0.2, Math.min(5.0, zoom));
        this.render();
    }

    public render() {
        if (!this.bins.length || this.canvas.width === 0) return;
        const ctx = this.ctx;
        ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);

        const startBin = Math.max(0, Math.floor(this.cameraX / this.zoom));
        const endBin = Math.min(this.totalBins - 1, Math.ceil((this.cameraX + this.canvas.width) / this.zoom));
        if (startBin >= endBin || startBin >= this.totalBins) return;

        const midY = this.canvas.height / 2;
        const maxHeight = (this.canvas.height - 8) / 2 * this.verticalZoom;

        for (let i = startBin; i <= endBin; i++) {
            const bin = this.bins[i];
            if (!bin) continue;

            const x = (i * this.zoom) - this.cameraX;
            // Em telas Retina, 1px do canvas = 1px real, então a barra fica fina e nítida
            const barWidth = 1;
            const offsetX = x + (this.zoom - barWidth) / 2;

            const amplitude = Math.abs(bin.max);
            const barHeight = amplitude * maxHeight * 2;
            const topY = midY - (barHeight / 2);

            ctx.fillStyle = '#00ff99';
            ctx.fillRect(offsetX, topY, barWidth, barHeight);
        }
    }
}