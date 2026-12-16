import os,sys
from pathlib import Path
os.chdir(Path(__file__).parent)
os.environ['HF_HUB_OFFLINE']='1'
os.environ['TOKENIZERS_PARALLELISM']='false'
import numpy as np, cv2, torch
from engine.encoder_decoder import DonutEncoderDecoder,DonutTokenizer
torch.set_num_threads(4)
device='cuda' if torch.cuda.is_available() else ('mps' if hasattr(torch.backends,'mps') and torch.backends.mps.is_available() else 'cpu')
def load():
 global tok,net
 tok=DonutTokenizer('model')
 net=DonutEncoderDecoder('model',len(tok),tok.pad_token_id,tok.bos_token_id,tok.eos_token_id)
 state=torch.load('model/pytorch_model.pth',map_location='cpu',weights_only=True)
 state=state.get('model',state)
 print('checkpoint',len(state),list(state)[:2],flush=True)
 if next(iter(state)).startswith('model.model.'):state={k[6:]:v for k,v in state.items() if k.startswith('model.')}
 net.load_state_dict(state,strict=True)
 net.eval().to(device)
 print('UniMERNet Base ready',device,flush=True)
def gray(im):
 if np.median(im)<112:im=255-im
 if im.max()-im.min()<10:raise ValueError('未检测到笔迹')
 return cv2.normalize(im,None,0,255,cv2.NORM_MINMAX)
def prepare(im):
 im=gray(im)
 x,y,w,h=cv2.boundingRect((im<200).astype('uint8'))
 if w<2 or h<2:raise ValueError('请重新框选完整公式')
 scale=min(672/w,192/h)
 a,b=max(1,int(w*scale)),max(1,int(h*scale))
 out=np.zeros((192,672),np.uint8)
 i,j=(192-b)//2,(672-a)//2
 out[i:i+b,j:j+a]=cv2.resize(im[y:y+h,x:x+w],(a,b))
 return (out.astype('float32')/255-.7931)/.1738
@torch.inference_mode()
def predict(images):
 result=[]
 for i in range(0,len(images),3):
  arr=np.stack([prepare(x) for x in images[i:i+3]])
  with torch.autocast('cuda',dtype=torch.float16,enabled=device=='cuda'):
   out=net.generate(torch.from_numpy(arr[:,None]).to(device),1.0,512,tok.bos_token_id,False,1.0)
  if out.shape[1]>=512:raise ValueError('公式过长，请缩小识别范围后重试')
  result.extend(tok.token2str(out.cpu()))
 return result
if __name__=='__main__':
 load()
 for p in sys.argv[1:]:print(p,predict([cv2.imread(p,0)]),flush=True)
