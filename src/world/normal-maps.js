import * as THREE from 'three';

function makeNormalTexture(width,height,heightAt) {
  const canvas=document.createElement('canvas');
  canvas.width=width;canvas.height=height;
  const ctx=canvas.getContext('2d',{willReadFrequently:true});
  const pixels=ctx.createImageData(width,height),data=pixels.data;
  const sample=(x,y)=>heightAt((x+width)%width,(y+height)%height);
  for(let y=0;y<height;y++) for(let x=0;x<width;x++) {
    const dx=(sample(x+1,y)-sample(x-1,y))*0.5;
    const dy=(sample(x,y+1)-sample(x,y-1))*0.5;
    const nx=-dx,ny=-dy,nz=1,len=Math.hypot(nx,ny,nz),i=(y*width+x)*4;
    data[i]=(nx/len*0.5+0.5)*255;
    data[i+1]=(ny/len*0.5+0.5)*255;
    data[i+2]=(nz/len*0.5+0.5)*255;
    data[i+3]=255;
  }
  ctx.putImageData(pixels,0,0);
  const texture=new THREE.CanvasTexture(canvas);
  texture.colorSpace=THREE.NoColorSpace;
  texture.generateMipmaps=true;
  texture.minFilter=THREE.LinearMipmapLinearFilter;
  texture.magFilter=THREE.LinearFilter;
  return texture;
}

export function createSnowNormalMap() {
  const size=256;
  return makeNormalTexture(size,size,(x,y)=>{
    const u=x/size,v=y/size;
    return 0.12*Math.sin(v*Math.PI*2*5+0.8*Math.sin(u*Math.PI*2*2))
      +0.035*Math.sin(u*Math.PI*2*31+v*Math.PI*2*3)
      +0.018*Math.sin(u*Math.PI*2*67+v*Math.PI*2*43);
  });
}

export function createRockNormalMap() {\n  const size=256;\n  return makeNormalTexture(size,size,(x,y)=>{\n    const u=x/size,v=y/size;\n    return 0.09*Math.sin(u*Math.PI*2*7+0.7*Math.sin(v*Math.PI*2*5))\n      +0.06*Math.sin(v*Math.PI*2*11+u*Math.PI*2*3)\n      +0.025*Math.sin(u*Math.PI*2*29+v*Math.PI*2*23);\n  });\n}\n\nexport function createRoadNormalMap() {
  const width=384,height=384;
  return makeNormalTexture(width,height,(x,y)=>{
    const u=x/width*6.4,v=y/height*9.6;
    let h=0;
    for(const center of [2.4,4.0]) {
      const lateral=u-center;
      const lane=Math.exp(-Math.pow(lateral/0.48,4));
      const along=(v+0.28*lateral+9.6)%0.8;
      const tread=Math.exp(-Math.pow((along-0.4)/0.16,4));
      h+=lane*0.11*tread;
    }
    h+=0.012*Math.sin(u*Math.PI*2/0.16)*Math.sin(v*Math.PI*2/0.22);
    return h;
  });
}
